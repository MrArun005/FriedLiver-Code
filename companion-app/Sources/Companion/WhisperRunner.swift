import CompanionCore
import CryptoKit
import Foundation

/// whisper.cpp on this Mac, for the option Wake Word › Accurate Speech (off by default). The model is downloaded once,
/// over HTTPS from the pinned URL (WhisperModel), into Application Support/FriedLiver Companion/whisper, and is used
/// only when its size and SHA-256 match; whisper-cli is built from pinned source and bundled (scripts/bundle.sh).
/// The audio goes to whisper-cli on stdin and the words come back on stdout: nothing is written to disk.
final class WhisperRunner: NSObject, URLSessionDownloadDelegate {
    static let shared = WhisperRunner()

    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("FriedLiver Companion/whisper", isDirectory: true)
    var model: URL { dir.appendingPathComponent(WhisperModel.file) }
    var binary: URL? {
        guard let url = Bundle.main.resourceURL?.appendingPathComponent("whisper/whisper-cli"), FileManager.default.isExecutableFile(atPath: url.path) else { return nil }
        return url
    }
    private(set) var isReady = false
    private var downloading = false
    private var progress: (Int) -> Void = { _ in }
    private var done: (String?) -> Void = { _ in }

    /// Whether the model on disk is the pinned one (hashed off the main thread).
    private static func matches(_ url: URL) -> Bool {
        guard let attrs = try? FileManager.default.attributesOfItem(atPath: url.path), (attrs[.size] as? NSNumber)?.intValue == WhisperModel.bytes,
              let handle = try? FileHandle(forReadingFrom: url) else { return false }
        defer { try? handle.close() }
        var hash = SHA256()
        while let chunk = try? handle.read(upToCount: 1 << 20), !chunk.isEmpty { hash.update(data: chunk) }
        return hash.finalize().map { String(format: "%02x", $0) }.joined() == WhisperModel.sha256
    }

    /// Ready to use, downloading first when needed. `progress` in percent; `done(nil)` when ready, else why not. Main thread.
    func prepare(progress: @escaping (Int) -> Void, done: @escaping (String?) -> Void) {
        guard binary != nil else { return done("whisper.cpp isn't in this build of the Companion") }
        if isReady { return done(nil) }
        guard !downloading else { return }
        self.progress = progress
        self.done = done
        DispatchQueue.global(qos: .utility).async {
            let ok = WhisperRunner.matches(self.model)
            DispatchQueue.main.async {
                if ok { self.isReady = true; return done(nil) }
                try? FileManager.default.removeItem(at: self.model)
                self.downloading = true
                let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: .main)
                session.downloadTask(with: WhisperModel.url).resume()
            }
        }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite _: Int64) {
        progress(Int(Double(totalBytesWritten) / Double(WhisperModel.bytes) * 100))
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(request.url?.scheme == "https" ? request : nil) // only HTTPS, to Hugging Face's CDN
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        // Checked before it is moved into place: a wrong size or hash is deleted.
        let ok = WhisperRunner.matches(location)
        if ok {
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try? FileManager.default.removeItem(at: model)
            try? FileManager.default.moveItem(at: location, to: model)
        }
        downloading = false
        isReady = ok && FileManager.default.fileExists(atPath: model.path)
        session.finishTasksAndInvalidate()
        done(isReady ? nil : "the download did not match its checksum")
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error, downloading else { return }
        downloading = false
        session.finishTasksAndInvalidate()
        done(error.localizedDescription)
    }

    /// 16 kHz mono 16-bit samples to words; `done` on the main thread with nil when whisper failed, and `named` true when
    /// the words came after the name, taken off the front (WhisperModel.afterWake): said to her by name (FollowUp.judge).
    func transcribe(_ pcm: Data, names: [String], done: @escaping (_ text: String?, _ named: Bool) -> Void) {
        guard isReady, let bin = binary else { return done(nil, false) }
        DispatchQueue.global(qos: .userInitiated).async {
            let p = Process()
            p.executableURL = bin
            p.arguments = WhisperModel.arguments(model: self.model.path, samples: pcm.count / 2, threads: min(8, max(1, ProcessInfo.processInfo.activeProcessorCount / 2)), prompt: WhisperModel.prompt(names: names))
            p.currentDirectoryURL = FileManager.default.temporaryDirectory
            let input = Pipe(), output = Pipe()
            p.standardInput = input
            p.standardOutput = output
            p.standardError = FileHandle.nullDevice
            var text: String?
            var named = false
            do {
                try p.run()
                input.fileHandleForWriting.write(WhisperModel.wav(pcm))
                try? input.fileHandleForWriting.close()
                let out = output.fileHandleForReading.readDataToEndOfFile()
                p.waitUntilExit()
                if p.terminationStatus == 0 {
                    let heard = WhisperModel.clean(String(decoding: out, as: UTF8.self))
                    let rest = WhisperModel.afterWake(heard, names: names)
                    text = rest
                    named = rest != heard // afterWake gives the text back as it was when no name was there
                }
            } catch {
                text = nil
            }
            let heardText = text, heardNamed = named
            DispatchQueue.main.async { done(heardText, heardNamed) }
        }
    }
}
