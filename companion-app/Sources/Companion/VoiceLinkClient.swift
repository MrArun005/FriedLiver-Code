import AppKit
import CompanionCore
import Darwin
import Foundation

/// The connection to the FriedLiver window voice goes to: its local socket (from its link file in
/// ~/.friedliver/companion), opened with that window's token. Lines go out in order; the editor's answers
/// come back on the main thread.
final class VoiceLinkClient {
    private static let folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".friedliver/companion")

    var onReply: (VoiceReply) -> Void = { _ in }
    private var fd: Int32 = -1
    private var connectedTo: VoiceLinkInfo?
    private let writes = DispatchQueue(label: "dev.friedliver.companion.voice-out")
    /// How long a typed line waits for FriedLiver's `got` once written, before it counts as not confirmed.
    private static let ackWait: TimeInterval = 5
    /// Typed lines waiting for `got` (sendConfirmed), on the main thread.
    private var acks = AckWaits<(Delivery) -> Void>()

    /// The editor window to talk to now: the live one most recently in front.
    static func current() -> VoiceLinkInfo? {
        let files = ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.fileSizeKey])) ?? [])
            .filter { $0.lastPathComponent.hasPrefix("voice-") && $0.pathExtension == "json" }
            .prefix(20)
        let texts: [String] = files.compactMap { file in
            guard let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 16_000 else { return nil }
            return try? String(contentsOf: file, encoding: .utf8)
        }
        return VoiceLinkInfo.pick(texts: texts) { pid in kill(pid_t(pid), 0) == 0 || errno == EPERM }
    }

    /// Connected to the window most recently in front (reconnecting when that changed). False when no
    /// FriedLiver window listens.
    func connect() -> Bool {
        guard let link = VoiceLinkClient.current() else {
            close()
            return false
        }
        if fd >= 0, connectedTo?.pid == link.pid, connectedTo?.address == link.address { return true }
        close()
        let sock = socket(AF_UNIX, SOCK_STREAM, 0)
        guard sock >= 0 else { return false }
        var on: Int32 = 1
        setsockopt(sock, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let path = Array(link.address.utf8CString)
        let room = MemoryLayout.size(ofValue: addr.sun_path)
        guard path.count <= room else {
            Darwin.close(sock)
            return false
        }
        withUnsafeMutableBytes(of: &addr.sun_path) { raw in
            for (i, byte) in path.enumerated() { raw[i] = UInt8(bitPattern: byte) }
        }
        let ok = withUnsafePointer(to: &addr) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(sock, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
        }
        guard ok == 0 else {
            Darwin.close(sock)
            return false
        }
        fd = sock
        connectedTo = link
        acks.reset()
        read(sock)
        send(VoiceWire.hello(token: link.token))
        return true
    }

    /// The window it talks to, while connected.
    var workspace: String? { fd >= 0 ? connectedTo?.workspace : nil }

    // MARK: - Starting FriedLiver for voice

    private static let editorBundleID = "com.friedliver.app"
    /// How long a started editor has to open its voice link.
    private static let startWait: TimeInterval = 30
    /// What was said or typed while FriedLiver was starting, sent in order once it listens; with each line, who waits
    /// to hear whether it was written (send's `done`).
    private var held = HeldLines<(line: String, done: ((Bool) -> Void)?)>()
    private var startTimer: Timer?
    /// FriedLiver is starting for voice: lines are held until it listens.
    var isStarting: Bool { startTimer != nil }
    /// The started editor listens (true), or did not within the wait (false; what was held is dropped).
    var onStarted: (Bool) -> Void = { _ in }

    /// No FriedLiver window listens: start FriedLiver in the background, hidden and not brought forward, with the
    /// one-time note that keeps its setup and Welcome pages and voice chats off screen (src/host/startHidden.ts).
    /// False when FriedLiver is not installed.
    func startEditor() -> Bool {
        if isStarting { return true }
        guard let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: VoiceLinkClient.editorBundleID) else { return false }
        let note = VoiceLinkClient.folder.appendingPathComponent("start-hidden")
        let at = Int64(Date().timeIntervalSince1970 * 1000)
        try? FileManager.default.createDirectory(at: VoiceLinkClient.folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try? FileManager.default.removeItem(at: note) // never write through a link left there
        FileManager.default.createFile(atPath: note.path, contents: Data("{\"at\":\(at)}".utf8), attributes: [.posixPermissions: 0o600])
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = false
        configuration.hides = true
        configuration.addsToRecentItems = false
        NSWorkspace.shared.openApplication(at: app, configuration: configuration) { _, error in
            guard error != nil else { return }
            DispatchQueue.main.async { [weak self] in self?.startEnded(false) }
        }
        let began = Date()
        startTimer = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] _ in
            guard let self else { return }
            if self.connect() { return self.startEnded(true) }
            if Date().timeIntervalSince(began) > VoiceLinkClient.startWait { self.startEnded(false) }
        }
        return true
    }

    private func startEnded(_ ok: Bool) {
        guard isStarting else { return }
        startTimer?.invalidate()
        startTimer = nil
        let lines = held.take()
        if ok { lines.forEach { send($0.line, done: $0.done) } } // after the hello connect() sent, on the same ordered queue
        onStarted(ok)
        if !ok { lines.forEach { $0.done?(false) } }
    }

    /// The orb's stop: what was said or typed while FriedLiver starts is dropped, so none of it reaches the editor once it
    /// listens (a request held there would otherwise start after the stop). Whoever waits on a held line is told it was
    /// not sent. FriedLiver itself goes on starting.
    func dropHeld() {
        held.take().forEach { $0.done?(false) }
    }

    /// One line to the editor, after those before it. `done`, on the main thread: true once the line is written to the
    /// editor's socket; false when it could not be (no editor listens, the link broke, too much is held, or what was held
    /// was dropped: a stop, or FriedLiver did not start). While FriedLiver starts, it is held and told once it is sent.
    func send(_ line: String, done: ((Bool) -> Void)? = nil) {
        if fd < 0, isStarting, !line.isEmpty {
            if !held.hold((line: line, done: done)) { done?(false) }
            return
        }
        let sock = fd
        guard sock >= 0, !line.isEmpty else {
            if let done { DispatchQueue.main.async { done(false) } }
            return
        }
        writes.async { [weak self] in
            let bytes = Array(line.utf8)
            let count = bytes.count
            var sent = 0
            while sent < count {
                let from = sent
                let n = bytes.withUnsafeBytes { Darwin.write(sock, $0.baseAddress! + from, count - from) }
                if n <= 0 {
                    DispatchQueue.main.async {
                        if self?.fd == sock { self?.close() }
                        done?(false)
                    }
                    return
                }
                sent += n
            }
            if let done { DispatchQueue.main.async { done(true) } }
        }
    }

    /// A typed line that counts as sent only once FriedLiver says it took it. `done`, on the main thread, once: `sent` on
    /// its `got` (from an older FriedLiver that never answers, once written), `notSent` when it was not written (as
    /// send's false: nothing listens, the link broke, a stop dropped it), `unconfirmed` when no `got` came within ackWait
    /// of the write. The wait is set before the line goes, so a quick `got` is never missed.
    func sendConfirmed(_ line: String, id: String, done: @escaping (Delivery) -> Void) {
        guard acks.wait(id, done) else {
            return send(line) { ok in done(ok ? .sent : .notSent) }
        }
        send(line) { [weak self] ok in
            guard let self else { return }
            guard ok else {
                if let waiting = self.acks.settle(id) { waiting(.notSent) }
                return
            }
            Timer.scheduledTimer(withTimeInterval: VoiceLinkClient.ackWait, repeats: false) { [weak self] _ in
                if let waiting = self?.acks.settle(id) { waiting(.unconfirmed) }
            }
        }
    }

    func close() {
        guard fd >= 0 else { return }
        Darwin.shutdown(fd, SHUT_RDWR)
        Darwin.close(fd)
        fd = -1
        connectedTo = nil
        // What waited on this link's `got` will not hear it. (Not before: while FriedLiver starts, connect() closes
        // nothing open, and a held line's wait is settled by send's own answer.)
        acks.takeAll().forEach { $0(.notSent) }
    }

    /// The editor's answers, one JSON line each, on a thread of their own.
    private func read(_ sock: Int32) {
        Thread.detachNewThread { [weak self] in
            var buffer = [UInt8]()
            var chunk = [UInt8](repeating: 0, count: 4096)
            while true {
                let n = chunk.withUnsafeMutableBytes { Darwin.read(sock, $0.baseAddress, 4096) }
                if n <= 0 { break }
                buffer.append(contentsOf: chunk[0..<n])
                if buffer.count > 2 * 1024 * 1024 { break } // a call's notes fit in one line
                while let newline = buffer.firstIndex(of: 10) {
                    let line = String(decoding: buffer[..<newline], as: UTF8.self)
                    buffer.removeSubrange(...newline)
                    // `got` settles a typed line and is not shown; `ready` also says whether `got` will come.
                    if let id = VoiceWire.got(line) {
                        DispatchQueue.main.async {
                            guard let self, self.fd == sock, let waiting = self.acks.settle(id) else { return }
                            waiting(.sent)
                        }
                        continue
                    }
                    if let supported = VoiceWire.readyAcks(line) {
                        DispatchQueue.main.async {
                            guard let self, self.fd == sock else { return }
                            self.acks.ready(acks: supported).forEach { $0(.sent) }
                        }
                    }
                    if let reply = VoiceWire.reply(line) { DispatchQueue.main.async { self?.onReply(reply) } }
                }
            }
            DispatchQueue.main.async { if self?.fd == sock { self?.close() } }
        }
    }
}
