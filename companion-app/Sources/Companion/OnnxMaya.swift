import CompanionCore
import Darwin
import Foundation

/// Maya's model run by ONNX Runtime on this Mac: Microsoft's libonnxruntime.dylib (MayaRuntime, downloaded and checked
/// by SHA-256 first) is opened with dlopen and called through its C API: OrtGetApiBase() → GetApi(32) gives the OrtApi
/// table of function pointers, and only the entries Maya needs are read from it, by their place (OrtTable, counted in
/// the v1.32.0 header). The session is opened when first needed and let go after 5 minutes without a reply (MayaIdle),
/// as maya.js does; the library itself stays loaded.
final class OnnxMaya: MayaModel {
    struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ why: String) { errorDescription = why }
    }

    // The C functions, as declared in onnxruntime_c_api.h (ORT_API_CALL is empty on the Mac: the C convention).
    // Every Ort* handle is an OpaquePointer; an OrtStatus* of nil is success; size_t is Int; C enums are Int32.
    private typealias GetApiBase = @convention(c) () -> UnsafeRawPointer?
    private typealias GetApi = @convention(c) (UInt32) -> UnsafeRawPointer?
    private typealias GetErrorMessage = @convention(c) (OpaquePointer?) -> UnsafePointer<CChar>?
    private typealias CreateEnv = @convention(c) (Int32, UnsafePointer<CChar>?, UnsafeMutablePointer<OpaquePointer?>?) -> OpaquePointer?
    private typealias CreateSessionOptions = @convention(c) (UnsafeMutablePointer<OpaquePointer?>?) -> OpaquePointer?
    private typealias OnOptions = @convention(c) (OpaquePointer?) -> OpaquePointer?
    private typealias OnOptionsInt = @convention(c) (OpaquePointer?, Int32) -> OpaquePointer?
    private typealias CreateSession = @convention(c) (OpaquePointer?, UnsafePointer<CChar>?, OpaquePointer?, UnsafeMutablePointer<OpaquePointer?>?) -> OpaquePointer?
    private typealias CreateCpuMemoryInfo = @convention(c) (Int32, Int32, UnsafeMutablePointer<OpaquePointer?>?) -> OpaquePointer?
    private typealias CreateTensor = @convention(c) (OpaquePointer?, UnsafeMutableRawPointer?, Int, UnsafePointer<Int64>?, Int, Int32, UnsafeMutablePointer<OpaquePointer?>?) -> OpaquePointer?
    private typealias Run = @convention(c) (OpaquePointer?, OpaquePointer?, UnsafePointer<UnsafePointer<CChar>?>?, UnsafePointer<OpaquePointer?>?, Int,
                                            UnsafePointer<UnsafePointer<CChar>?>?, Int, UnsafeMutablePointer<OpaquePointer?>?) -> OpaquePointer?
    private typealias GetData = @convention(c) (OpaquePointer?, UnsafeMutablePointer<UnsafeMutableRawPointer?>?) -> OpaquePointer?
    private typealias GetTypeAndShape = @convention(c) (OpaquePointer?, UnsafeMutablePointer<OpaquePointer?>?) -> OpaquePointer?
    private typealias GetElementType = @convention(c) (OpaquePointer?, UnsafeMutablePointer<Int32>?) -> OpaquePointer?
    private typealias GetElementCount = @convention(c) (OpaquePointer?, UnsafeMutablePointer<Int>?) -> OpaquePointer?
    private typealias Release = @convention(c) (OpaquePointer?) -> Void

    private let api: UnsafeRawPointer
    private let modelPath: String
    private let threads: Int32
    private var env: OpaquePointer?
    private var memory: OpaquePointer?
    private var session: OpaquePointer?
    /// The C strings of the input and output names, kept for the life of this object.
    private let inputNames: [UnsafePointer<CChar>?]
    private let outputNames: [UnsafePointer<CChar>?]
    private let lock = NSLock()
    private var idle = MayaIdle()

    /// Opens the library (already checked against its SHA-256) and the runtime's environment; the model is opened at
    /// the first sound().
    init(library: URL, model: URL) throws {
        guard let handle = dlopen(library.path, RTLD_NOW | RTLD_LOCAL) else {
            throw Failure("ONNX Runtime did not open (\(dlerror().map { String(cString: $0) } ?? "no reason given"))")
        }
        guard let sym = dlsym(handle, "OrtGetApiBase"), let base = unsafeBitCast(sym, to: GetApiBase.self)() else {
            throw Failure("this ONNX Runtime has no OrtGetApiBase")
        }
        // struct OrtApiBase { GetApi; GetVersionString; }: GetApi is the first pointer.
        let getApi = unsafeBitCast(base.load(as: UnsafeRawPointer.self), to: GetApi.self)
        guard let api = getApi(OrtTable.apiVersion) else { throw Failure("this ONNX Runtime does not offer API version \(OrtTable.apiVersion)") }
        self.api = api
        modelPath = model.path
        threads = MayaFeeds.threads(cores: ProcessInfo.processInfo.activeProcessorCount)
        inputNames = MayaFeeds.inputNames.map { UnsafePointer(strdup($0)) }
        outputNames = [UnsafePointer(strdup(MayaFeeds.outputName))]
        try check(fn(OrtTable.createEnv, CreateEnv.self)(OrtTable.loggingWarning, "maya", &env))
        try check(fn(OrtTable.createCpuMemoryInfo, CreateCpuMemoryInfo.self)(OrtTable.arenaAllocator, OrtTable.memTypeDefault, &memory))
    }

    deinit {
        lock.lock()
        closeSession()
        if let memory { fn(OrtTable.releaseMemoryInfo, Release.self)(memory) }
        if let env { fn(OrtTable.releaseEnv, Release.self)(env) }
        lock.unlock()
        (inputNames + outputNames).forEach { free(UnsafeMutablePointer(mutating: $0)) }
    }

    /// The function at `index` in the OrtApi table, as the C type it is declared with.
    private func fn<T>(_ index: Int, _ type: T.Type) -> T {
        unsafeBitCast(api.load(fromByteOffset: index * MemoryLayout<UnsafeRawPointer>.stride, as: UnsafeRawPointer.self), to: type)
    }

    /// An OrtStatus* to a thrown error with the runtime's message; the status is released.
    private func check(_ status: OpaquePointer?) throws {
        guard let status else { return }
        let message = fn(OrtTable.getErrorMessage, GetErrorMessage.self)(status).map { String(cString: $0) } ?? "unknown error"
        fn(OrtTable.releaseStatus, Release.self)(status)
        throw Failure(message)
    }

    /// The session as maya.js makes it: the CPU, basic graph optimisation, no memory arena, at most 6 threads. On lock.
    private func openSession() throws -> OpaquePointer {
        if let session { return session }
        var options: OpaquePointer?
        try check(fn(OrtTable.createSessionOptions, CreateSessionOptions.self)(&options))
        defer { fn(OrtTable.releaseSessionOptions, Release.self)(options) }
        try check(fn(OrtTable.setGraphOptimization, OnOptionsInt.self)(options, OrtTable.enableBasic))
        try check(fn(OrtTable.disableCpuMemArena, OnOptions.self)(options))
        try check(fn(OrtTable.setIntraOpThreads, OnOptionsInt.self)(options, threads))
        var made: OpaquePointer?
        try check(fn(OrtTable.createSession, CreateSession.self)(env, modelPath, options, &made))
        guard let made else { throw Failure("the model did not open") }
        session = made
        return made
    }

    /// On lock.
    private func closeSession() {
        if let session { fn(OrtTable.releaseSession, Release.self)(session) }
        session = nil
        idle.unloaded()
    }

    /// Lets the session go when it has not been used for 5 minutes (checked a little after that, each time it is used).
    private func scheduleIdleCheck() {
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + MayaIdle.seconds + 1) { [weak self] in
            guard let self else { return }
            self.lock.lock(); defer { self.lock.unlock() }
            if self.idle.due(Date()) { self.closeSession() }
        }
    }

    func sound(ids: [Int64], style: [Float], speed: Float) throws -> [Float] {
        guard !ids.isEmpty, style.count == MayaFiles.styleWidth else { throw Failure("the piece's input is not the model's shape") }
        lock.lock()
        idle.begin(Date())
        defer {
            idle.end(Date())
            lock.unlock()
            scheduleIdleCheck()
        }
        let session = try openSession()
        let shapes = MayaFeeds.shapes(ids: ids)

        // The inputs' memory, owned here until the run is over (the tensors only point at it).
        let idBuf = UnsafeMutableBufferPointer<Int64>.allocate(capacity: ids.count)
        let styleBuf = UnsafeMutableBufferPointer<Float>.allocate(capacity: style.count)
        let speedBuf = UnsafeMutableBufferPointer<Float>.allocate(capacity: 1)
        defer { idBuf.deallocate(); styleBuf.deallocate(); speedBuf.deallocate() }
        _ = idBuf.initialize(from: ids)
        _ = styleBuf.initialize(from: style)
        speedBuf[0] = speed

        var inputs: [OpaquePointer?] = [nil, nil, nil]
        defer { inputs.forEach { if let v = $0 { fn(OrtTable.releaseValue, Release.self)(v) } } }
        let create = fn(OrtTable.createTensorWithData, CreateTensor.self)
        try shapes.ids.withUnsafeBufferPointer { s in
            try check(create(memory, UnsafeMutableRawPointer(idBuf.baseAddress), ids.count * MemoryLayout<Int64>.stride, s.baseAddress, s.count, OrtTable.int64, &inputs[0]))
        }
        try shapes.style.withUnsafeBufferPointer { s in
            try check(create(memory, UnsafeMutableRawPointer(styleBuf.baseAddress), style.count * MemoryLayout<Float>.stride, s.baseAddress, s.count, OrtTable.float32, &inputs[1]))
        }
        try shapes.speed.withUnsafeBufferPointer { s in
            try check(create(memory, UnsafeMutableRawPointer(speedBuf.baseAddress), MemoryLayout<Float>.stride, s.baseAddress, s.count, OrtTable.float32, &inputs[2]))
        }

        var outputs: [OpaquePointer?] = [nil]
        defer { if let v = outputs[0] { fn(OrtTable.releaseValue, Release.self)(v) } }
        let run = fn(OrtTable.run, Run.self)
        try inputNames.withUnsafeBufferPointer { inNames in
            try inputs.withUnsafeBufferPointer { ins in
                try outputNames.withUnsafeBufferPointer { outNames in
                    try outputs.withUnsafeMutableBufferPointer { outs in
                        try check(run(session, nil, inNames.baseAddress, ins.baseAddress, ins.count, outNames.baseAddress, outNames.count, outs.baseAddress))
                    }
                }
            }
        }
        guard let wave = outputs[0] else { throw Failure("the model gave no waveform") }

        var info: OpaquePointer?
        try check(fn(OrtTable.getTensorTypeAndShape, GetTypeAndShape.self)(wave, &info))
        defer { fn(OrtTable.releaseTypeAndShape, Release.self)(info) }
        var type: Int32 = 0
        var count = 0
        try check(fn(OrtTable.getTensorElementType, GetElementType.self)(info, &type))
        try check(fn(OrtTable.getTensorElementCount, GetElementCount.self)(info, &count))
        guard type == OrtTable.float32 else { throw Failure("the waveform is not 32-bit floats") }
        var data: UnsafeMutableRawPointer?
        try check(fn(OrtTable.getTensorMutableData, GetData.self)(wave, &data))
        guard let data, count > 0 else { return [] }
        return Array(UnsafeBufferPointer(start: data.assumingMemoryBound(to: Float.self), count: count))
    }
}
