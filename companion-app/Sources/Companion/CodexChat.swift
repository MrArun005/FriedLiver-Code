import Foundation

/// One JSON-lines helper per conversation. All state transitions run on the main queue.
final class CodexChat {
    private var process: Process?
    private var input: FileHandle?
    private(set) var busy = false
    var event: (String, String, String) -> Void = { _, _, _ in }

    func ask(_ text: String) -> Bool {
        guard !busy, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        do {
            if process == nil { try launch() }
            guard let input else { return false }
            busy = true
            try input.write(contentsOf: JSONEncoder().encode(text) + Data([10]))
            return true
        } catch {
            stop()
            event("error", "Install Node.js and Codex CLI, then run codex login.", "")
            return false
        }
    }

    private func launch() throws {
        guard let script = Bundle.main.url(forResource: "codex-chat", withExtension: "js") else {
            throw CocoaError(.fileNoSuchFile)
        }
        let child = Process(), source = Pipe(), output = Pipe()
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")
        child.environment = env
        child.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        child.arguments = ["node", script.path]
        child.standardInput = source
        child.standardOutput = output
        child.standardError = FileHandle.nullDevice
        try child.run()
        process = child
        input = source.fileHandleForWriting
        Task { @MainActor [weak self] in
            do {
                for try await line in output.fileHandleForReading.bytes.lines {
                    guard let self, self.process === child else { return }
                    let frame = try JSONDecoder().decode([String: String].self, from: Data(line.utf8))
                    let kind = frame["type"] ?? "error"
                    if kind != "delta" { self.busy = false }
                    self.event(kind, frame["text"] ?? frame["message"] ?? "Codex error", frame["speech"] ?? "")
                }
            } catch { /* report the disconnected helper below */ }
            guard let self, self.process === child else { return }
            let active = self.busy
            self.stop()
            if active { self.event("error", "Maya disconnected. Check Node.js and Codex CLI.", "") }
        }
    }

    func stop() {
        busy = false
        try? input?.close()
        input = nil
        if let process, process.isRunning { process.terminate() }
        process = nil
    }
}
