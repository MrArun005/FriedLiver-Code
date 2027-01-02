import AppKit

/// The mic: FriedLiver's own speech helper (native/friedliver-dictate.swift), which says what it hears as JSON lines.
@MainActor
final class Mic: ObservableObject {
    @Published var on = false
    @Published var level: Double = 0
    @Published var words = ""
    @Published var trouble = ""
    /// What was said, when it is over.
    var said: (String) -> Void = { _ in }
    private var process: Process?
    private var input: FileHandle?
    private var buffer = Data()

    func toggle() { on ? finish() : start() }

    private func start() {
        trouble = ""
        words = ""
        guard let helper = Bundle.main.resourceURL?.appendingPathComponent("engine/bin/friedliver-dictate"), FileManager.default.isExecutableFile(atPath: helper.path) else {
            trouble = "The mic is missing from this copy of Maya."
            return
        }
        let p = Process()
        p.executableURL = helper
        p.arguments = ["--locale", "auto", "--silence", "1.2", "--max", "60"]
        let into = Pipe(), out = Pipe()
        p.standardInput = into
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        out.fileHandleForReading.readabilityHandler = { [weak self] h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil }
            Task { @MainActor in self?.take(d) }
        }
        p.terminationHandler = { [weak self] ended in Task { @MainActor in if self?.process === ended { self?.over() } } }
        buffer = Data()
        do { try p.run() } catch {
            trouble = error.localizedDescription
            return
        }
        process = p
        input = into.fileHandleForWriting
        on = true
    }

    /// Closing its input ends the listening; its last words still come.
    private func finish() { try? input?.close() }

    private func over() {
        on = false
        level = 0
        process = nil
        input = nil
    }

    private func take(_ d: Data) {
        buffer.append(d)
        while let at = buffer.firstIndex(of: 10) {
            let line = buffer.subdata(in: buffer.startIndex..<at)
            buffer.removeSubrange(buffer.startIndex...at)
            guard let o = try? JSONSerialization.jsonObject(with: line) as? [String: Any] else { continue }
            if let v = o["level"] as? Double { level = v }
            if let t = o["partial"] as? String { words = t }
            if let t = o["final"] as? String {
                words = ""
                over()
                if !t.isEmpty { said(t) }
            }
            if let t = o["error"] as? String {
                trouble = t
                over()
            }
        }
    }
}
