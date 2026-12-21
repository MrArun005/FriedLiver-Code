import CompanionCore
import CryptoKit
import Darwin
import Foundation

/// Gets Maya's voice onto this Mac the first time she is picked, and loads it at every launch after: ONNX Runtime's
/// archive (MayaRuntime), the model, her voice and the two dictionaries (MayaFiles), each over HTTPS from its pinned URL
/// into Application Support/FriedLiver Companion/maya, kept only when its size and SHA-256 match (as WhisperRunner does
/// for its model). From the archive only the library and its licence are taken, with /usr/bin/tar (no shell), into a
/// new folder of its own that is checked before anything is moved: regular files only, nothing outside it, the
/// library's own SHA-256. Then OnnxMaya opens it and MayaSpeaker loads her; a short warm-up shows it all works.
final class MayaInstaller: NSObject, URLSessionDownloadDelegate {
    static let shared = MayaInstaller()

    /// ONNX Runtime's library is built for macOS 14 and later; on 13 she is not offered.
    static var supported: Bool {
        if #available(macOS 14.0, *) { return true }
        return false
    }

    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("FriedLiver Companion/maya", isDirectory: true)
    var library: URL { dir.appendingPathComponent(MayaRuntime.libraryName) }
    var license: URL { dir.appendingPathComponent("onnxruntime-LICENSE.txt") }
    func local(_ file: MayaFiles.File) -> URL { dir.appendingPathComponent(file.name) }

    /// Percent of the whole download while it runs; nil when nothing is downloading.
    private(set) var progress: Int?
    private var busy = false
    /// Whether a caller of the check now running wants the files downloaded when they are missing.
    private var wantsDownload = false
    private var waiting: [MayaFiles.File] = []
    private var have: [String] = []
    private var speaker: MayaSpeaker?
    private var onProgress: (Int) -> Void = { _ in }
    private var onDone: (String?) -> Void = { _ in }
    /// The delegate's queue: one file at a time, its hashing and unpacking off the main thread.
    private let delegateQueue: OperationQueue = {
        let q = OperationQueue()
        q.maxConcurrentOperationCount = 1
        q.qualityOfService = .utility
        return q
    }()

    /// Whether the file at `url` has this size and SHA-256 (read in 1 MB pieces).
    static func matches(_ url: URL, bytes: Int, sha256: String) -> Bool {
        guard let attrs = try? FileManager.default.attributesOfItem(atPath: url.path), (attrs[.size] as? NSNumber)?.intValue == bytes,
              let handle = try? FileHandle(forReadingFrom: url) else { return false }
        defer { try? handle.close() }
        var hash = SHA256()
        while let chunk = try? handle.read(upToCount: 1 << 20), !chunk.isEmpty { hash.update(data: chunk) }
        return hash.finalize().map { String(format: "%02x", $0) }.joined() == sha256
    }

    /// Whether `url` is a regular file itself (lstat: a link is not followed).
    static func isRegularFile(_ url: URL) -> Bool {
        var st = stat()
        return lstat(url.path, &st) == 0 && (st.st_mode & S_IFMT) == S_IFREG
    }

    /// The names (MayaDownload.files) already here and right. The archive counts as here when its library is.
    private func present() -> [String] {
        MayaDownload.files.filter { f in
            if f == MayaRuntime.archive {
                return MayaInstaller.isRegularFile(library) && MayaInstaller.matches(library, bytes: MayaRuntime.libraryBytes, sha256: MayaRuntime.librarySHA256)
            }
            return MayaInstaller.isRegularFile(local(f)) && MayaInstaller.matches(local(f), bytes: f.bytes, sha256: f.sha256)
        }.map(\.name)
    }

    /// Maya ready in `speaker`, downloading first when `download` and something is missing. `progress` in percent of
    /// the whole; `done(nil)` when she is ready, else why not, in plain words. Main thread, and calls back on it.
    func prepare(_ speaker: MayaSpeaker, download: Bool, progress: @escaping (Int) -> Void, done: @escaping (String?) -> Void) {
        if speaker.ready { return done(nil) }
        wantsDownload = wantsDownload || download
        guard !busy else {
            // Already on its way: the newest caller hears how it goes (and a pick during the launch check downloads).
            onProgress = progress
            onDone = done
            return
        }
        busy = true
        self.speaker = speaker
        onProgress = progress
        onDone = done
        DispatchQueue.global(qos: .utility).async {
            let have = self.present()
            DispatchQueue.main.async {
                self.have = have
                let missing = MayaDownload.files.filter { !have.contains($0.name) }
                if missing.isEmpty { return self.load() }
                guard self.wantsDownload else { return self.finish("her voice is not on this Mac yet") }
                do {
                    try FileManager.default.createDirectory(at: self.dir, withIntermediateDirectories: true)
                } catch {
                    return self.finish("couldn't make her folder (\(error.localizedDescription))")
                }
                self.waiting = missing
                self.progress = MayaDownload.percent(done: have, current: 0)
                self.onProgress(self.progress ?? 0)
                self.next()
            }
        }
    }

    /// Main thread: the next file, or loading when all are here.
    private func next() {
        guard let file = waiting.first else {
            progress = nil
            return load()
        }
        let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: delegateQueue)
        let task = session.downloadTask(with: file.url)
        task.taskDescription = file.name
        task.resume()
    }

    /// Main thread.
    private func finish(_ why: String?) {
        busy = false
        wantsDownload = false
        progress = nil
        waiting = []
        let done = onDone
        onDone = { _ in }
        onProgress = { _ in }
        done(why)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite _: Int64) {
        DispatchQueue.main.async {
            let pct = MayaDownload.percent(done: self.have, current: Int(totalBytesWritten))
            guard pct != self.progress, self.busy else { return }
            self.progress = pct
            self.onProgress(pct)
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(request.url?.scheme == "https" ? request : nil) // only HTTPS (GitHub's and Hugging Face's CDNs)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        // On the delegate queue, before `location` is deleted: checked, then moved into place (or unpacked).
        let file = MayaDownload.files.first { $0.name == downloadTask.taskDescription }
        var why: String?
        if let file {
            if !MayaInstaller.matches(location, bytes: file.bytes, sha256: file.sha256) {
                why = "a download did not match its checksum"
            } else if file == MayaRuntime.archive {
                do { try unpack(location) } catch { why = error.localizedDescription }
            } else {
                let target = local(file)
                try? FileManager.default.removeItem(at: target)
                do { try FileManager.default.moveItem(at: location, to: target) } catch { why = "couldn't keep a download (\(error.localizedDescription))" }
            }
        }
        session.finishTasksAndInvalidate()
        DispatchQueue.main.async {
            guard let file, self.busy else { return }
            if let why { return self.finish(why) }
            self.have.append(file.name)
            self.waiting.removeAll { $0 == file }
            self.next()
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error else { return }
        session.finishTasksAndInvalidate()
        DispatchQueue.main.async {
            guard self.busy else { return }
            self.finish(error.localizedDescription)
        }
    }

    /// The library and its licence out of the checked archive, into a new folder inside Maya's, checked there, then
    /// moved into place. The folder is removed whatever happens.
    private func unpack(_ archive: URL) throws {
        let fm = FileManager.default
        let scratch = dir.appendingPathComponent(".unpack-\(UUID().uuidString)", isDirectory: true)
        try fm.createDirectory(at: scratch, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: scratch) }
        let tar = Process()
        tar.executableURL = URL(fileURLWithPath: "/usr/bin/tar")
        tar.arguments = MayaRuntime.tarArguments(archive: archive.path, into: scratch.path)
        tar.currentDirectoryURL = scratch
        tar.standardInput = FileHandle.nullDevice
        tar.standardOutput = FileHandle.nullDevice
        tar.standardError = FileHandle.nullDevice
        try tar.run()
        tar.waitUntilExit()
        guard tar.terminationStatus == 0 else { throw OnnxMaya.Failure("couldn't unpack ONNX Runtime (tar ended with \(tar.terminationStatus))") }
        // Nothing but regular files and folders, all inside the scratch folder.
        let root = scratch.resolvingSymlinksInPath().path
        if let walk = fm.enumerator(at: scratch, includingPropertiesForKeys: [.isSymbolicLinkKey, .isRegularFileKey, .isDirectoryKey], options: []) {
            for case let url as URL in walk {
                let values = try url.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey, .isDirectoryKey])
                guard values.isSymbolicLink != true, values.isRegularFile == true || values.isDirectory == true,
                      MayaRuntime.isInside(url.resolvingSymlinksInPath().path, root: root) else {
                    throw OnnxMaya.Failure("ONNX Runtime's archive held something it should not")
                }
            }
        }
        let lib = scratch.appendingPathComponent(MayaRuntime.libraryMember)
        let lic = scratch.appendingPathComponent(MayaRuntime.licenseMember)
        guard MayaInstaller.isRegularFile(lib), MayaInstaller.isRegularFile(lic),
              MayaInstaller.matches(lib, bytes: MayaRuntime.libraryBytes, sha256: MayaRuntime.librarySHA256) else {
            throw OnnxMaya.Failure("ONNX Runtime's library did not match its checksum")
        }
        try? fm.removeItem(at: library)
        try? fm.removeItem(at: license)
        try fm.moveItem(at: lib, to: library)
        try fm.moveItem(at: lic, to: license)
    }

    /// Main thread: the runtime opened, her files loaded into the speaker and one word made, off the main thread.
    private func load() {
        guard let speaker else { return finish("nothing to load her into") }
        let library = self.library, model = local(MayaFiles.model), voice = local(MayaFiles.voice)
        let gold = local(MayaFiles.gold), silver = local(MayaFiles.silver)
        DispatchQueue.global(qos: .userInitiated).async {
            var why: String?
            do {
                let onnx = try OnnxMaya(library: library, model: model)
                try speaker.load(model: onnx, voiceFile: voice, gold: gold, silver: silver)
                try speaker.warmUp()
            } catch {
                speaker.unload()
                why = error.localizedDescription
            }
            DispatchQueue.main.async { self.finish(why) }
        }
    }
}
