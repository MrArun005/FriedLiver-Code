import AppKit
import Foundation

#if canImport(FoundationModels)
import FoundationModels

@available(macOS 26.0, *)
private struct OpenAppTool: Tool {
    let name = "openApp"
    let description = "Opens or brings to front a macOS application by name (e.g. Safari, Finder, Terminal, Notes, Music)."
    let status: @Sendable (String) -> Void

    struct Arguments: Generable {
        var appName: String
        static var generationSchema: GenerationSchema {
            GenerationSchema(type: Arguments.self, properties: [
                GenerationSchema.Property(name: "appName", description: "The application name, e.g. Safari or Terminal", type: String.self)
            ])
        }
        init(appName: String) { self.appName = appName }
        init(_ content: GeneratedContent) throws {
            self.appName = try content.value(String.self, forProperty: "appName")
        }
        var generatedContent: GeneratedContent {
            GeneratedContent(properties: ["appName": appName])
        }
    }

    func call(arguments: Arguments) async throws -> String {
        let query = arguments.appName.trimmingCharacters(in: .whitespacesAndNewlines)
        status("Opening \(query)…")
        let ok = await MainActor.run { () -> Bool in
            let candidates = [
                "/Applications/\(query).app",
                "/System/Applications/\(query).app",
                "/System/Applications/Utilities/\(query).app",
            ]
            for path in candidates where FileManager.default.fileExists(atPath: path) {
                NSWorkspace.shared.open(URL(fileURLWithPath: path))
                return true
            }
            if let running = NSWorkspace.shared.runningApplications.first(where: {
                ($0.localizedName ?? "").localizedCaseInsensitiveContains(query)
            }) {
                return running.activate()
            }
            return false
        }
        return ok ? "Opened \(query)." : "Could not find app named \(query)."
    }
}

@available(macOS 26.0, *)
private struct RunShellTool: Tool {
    let name = "runShell"
    let description = "Runs a local zsh command on the Mac to inspect files, git status, processes, or system info, and returns stdout/stderr."
    let status: @Sendable (String) -> Void

    struct Arguments: Generable {
        var command: String
        static var generationSchema: GenerationSchema {
            GenerationSchema(type: Arguments.self, properties: [
                GenerationSchema.Property(name: "command", description: "The zsh command to run", type: String.self)
            ])
        }
        init(command: String) { self.command = command }
        init(_ content: GeneratedContent) throws {
            self.command = try content.value(String.self, forProperty: "command")
        }
        var generatedContent: GeneratedContent {
            GeneratedContent(properties: ["command": command])
        }
    }

    func call(arguments: Arguments) async throws -> String {
        let cmd = arguments.command
        // Words the model chose, from what was said or read (the clipboard too): a person sees the command and says yes.
        guard await AppleAgentConsent.ask("Run this command?", cmd) else { return AppleAgentConsent.refused }
        status("Running command…")
        let result = await Task.detached(priority: .userInitiated) { () -> String in
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/bin/zsh")
            proc.arguments = ["-c", cmd]
            let pipe = Pipe()
            proc.standardOutput = pipe
            proc.standardError = pipe
            do {
                try proc.run()
                let timer = DispatchSource.makeTimerSource()
                timer.schedule(deadline: .now() + 10)
                timer.setEventHandler { if proc.isRunning { proc.terminate() } }
                timer.resume()
                proc.waitUntilExit()
                timer.cancel()
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                let text = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if text.isEmpty { return "(exit \(proc.terminationStatus), no output)" }
                return text.count > 1400 ? String(text.prefix(1400)) + "\n…(truncated)" : text
            } catch {
                return "Failed to run command: \(error.localizedDescription)"
            }
        }.value
        return result
    }
}

@available(macOS 26.0, *)
private struct EmptyArguments: Generable {
    static var generationSchema: GenerationSchema {
        GenerationSchema(type: EmptyArguments.self, properties: [])
    }
    init() {}
    init(_ content: GeneratedContent) throws {}
    var generatedContent: GeneratedContent { GeneratedContent(properties: [:]) }
}

@available(macOS 26.0, *)
private struct ListShortcutsTool: Tool {
    let name = "listShortcuts"
    let description = "Lists the user's available Apple Shortcuts by name."
    let status: @Sendable (String) -> Void
    typealias Arguments = EmptyArguments

    func call(arguments: EmptyArguments) async throws -> String {
        status("Checking shortcuts…")
        let list = await Task.detached { () -> String in
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/shortcuts")
            proc.arguments = ["list"]
            let pipe = Pipe()
            proc.standardOutput = pipe
            try? proc.run()
            proc.waitUntilExit()
            let text = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
            return text.isEmpty ? "No shortcuts found." : String(text.prefix(1200))
        }.value
        return list
    }
}

@available(macOS 26.0, *)
private struct RunShortcutTool: Tool {
    let name = "runShortcut"
    let description = "Runs a macOS Shortcut by its exact name."
    let status: @Sendable (String) -> Void

    struct Arguments: Generable {
        var name: String
        static var generationSchema: GenerationSchema {
            GenerationSchema(type: Arguments.self, properties: [
                GenerationSchema.Property(name: "name", description: "Exact name of the Shortcut to run", type: String.self)
            ])
        }
        init(name: String) { self.name = name }
        init(_ content: GeneratedContent) throws {
            self.name = try content.value(String.self, forProperty: "name")
        }
        var generatedContent: GeneratedContent {
            GeneratedContent(properties: ["name": name])
        }
    }

    func call(arguments: Arguments) async throws -> String {
        let shortcutName = arguments.name
        // A Shortcut can do anything it was built to: asked first, as a command is.
        guard await AppleAgentConsent.ask("Run this Shortcut?", shortcutName) else { return AppleAgentConsent.refused }
        status("Running \(shortcutName)…")
        await Task.detached {
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/shortcuts")
            proc.arguments = ["run", shortcutName]
            try? proc.run()
        }.value
        return "Triggered shortcut '\(shortcutName)'."
    }
}

@available(macOS 26.0, *)
private struct ClipboardTool: Tool {
    let name = "clipboard"
    let description = "Reads the current clipboard text or copies new text to the clipboard."
    let status: @Sendable (String) -> Void

    struct Arguments: Generable {
        var action: String
        var text: String?
        static var generationSchema: GenerationSchema {
            GenerationSchema(type: Arguments.self, properties: [
                GenerationSchema.Property(name: "action", description: "'read' to read current clipboard, or 'write' to copy text", type: String.self),
                GenerationSchema.Property(name: "text", description: "Text to copy when action is 'write'", type: String?.self),
            ])
        }
        init(action: String, text: String? = nil) { self.action = action; self.text = text }
        init(_ content: GeneratedContent) throws {
            self.action = try content.value(String.self, forProperty: "action")
            self.text = try? content.value(String?.self, forProperty: "text")
        }
        var generatedContent: GeneratedContent {
            GeneratedContent(properties: ["action": action, "text": text])
        }
    }

    func call(arguments: Arguments) async throws -> String {
        status("Checking clipboard…")
        let out = await MainActor.run { () -> String in
            let pb = NSPasteboard.general
            if arguments.action.lowercased() == "write", let text = arguments.text {
                pb.clearContents()
                pb.setString(text, forType: .string)
                return "Copied to clipboard."
            }
            let current = pb.string(forType: .string) ?? ""
            return current.isEmpty ? "Clipboard is empty." : String(current.prefix(1000))
        }
        return out
    }
}

@available(macOS 26.0, *)
private struct StartTimerTool: Tool {
    let name = "startTimer"
    let description = "Starts a countdown timer in minutes."
    let start: @Sendable (Int) -> Void

    struct Arguments: Generable {
        var minutes: Int
        static var generationSchema: GenerationSchema {
            GenerationSchema(type: Arguments.self, properties: [
                GenerationSchema.Property(name: "minutes", description: "Duration in minutes (1 to 180)", type: Int.self)
            ])
        }
        init(minutes: Int) { self.minutes = minutes }
        init(_ content: GeneratedContent) throws {
            self.minutes = try content.value(Int.self, forProperty: "minutes")
        }
        var generatedContent: GeneratedContent {
            GeneratedContent(properties: ["minutes": minutes])
        }
    }

    func call(arguments: Arguments) async throws -> String {
        let mins = max(1, min(180, arguments.minutes))
        await MainActor.run { start(mins) }
        return "Started a \(mins)-minute timer."
    }
}

@available(macOS 26.0, *)
private struct PerformActionTool: Tool {
    let name = "performCharacterAction"
    let description = "Makes the on-screen Companion character perform its signature move or action."
    let perform: @Sendable () -> Void
    typealias Arguments = EmptyArguments

    func call(arguments: EmptyArguments) async throws -> String {
        await MainActor.run { perform() }
        return "Performed character action."
    }
}
#endif

/// The person's yes before the on-device model runs a command or a Shortcut: the exact words shown, "Don't Run"
/// the default, so Return or Escape never runs it. Nothing the model reads or hears can answer this.
enum AppleAgentConsent {
    static let refused = "The user did not allow this. Do not try it another way; say what you would have run."

    static func ask(_ title: String, _ detail: String) async -> Bool {
        await MainActor.run {
            let alert = NSAlert()
            alert.messageText = title
            alert.informativeText = String(detail.prefix(600))
            alert.alertStyle = .warning
            alert.addButton(withTitle: "Don't Run")
            alert.addButton(withTitle: "Run")
            NSApp.activate(ignoringOtherApps: true)
            return alert.runModal() == .alertSecondButtonReturn
        }
    }
}

/// On-device Apple Intelligence agent powered by Apple's `FoundationModels` framework.
final class AppleAgent {
    private let onTimer: @Sendable (Int) -> Void
    private let onAct: @Sendable () -> Void
    private let onStatus: @Sendable (String) -> Void
    private var sessionStorage: Any?
    private var lastTask: Task<Void, Never>?

    init(
        onTimer: @escaping @Sendable (Int) -> Void,
        onAct: @escaping @Sendable () -> Void,
        onStatus: @escaping @Sendable (String) -> Void = { _ in }
    ) {
        self.onTimer = onTimer
        self.onAct = onAct
        self.onStatus = onStatus
    }

    var isAvailable: Bool {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            return SystemLanguageModel.default.availability == .available
        }
        #endif
        return false
    }

    var statusNote: String {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available:
                return "Ready (on-device Apple Intelligence)"
            case .unavailable(let reason):
                return "Apple Intelligence unavailable: \(reason)"
            @unknown default:
                return "Apple Intelligence unavailable"
            }
        }
        #endif
        return "Requires macOS 26+ with Apple Intelligence"
    }

    func reset() {
        lastTask?.cancel()
        lastTask = nil
        sessionStorage = nil
        prewarm()
    }

    /// Preloads the on-device model & tool schemas in the background so the first prompt is fast.
    func prewarm() {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            guard SystemLanguageModel.default.availability == .available else { return }
            let session = ensureSession()
            session.prewarm()
        }
        #endif
    }

    #if canImport(FoundationModels)
    @available(macOS 26.0, *)
    private func ensureSession() -> LanguageModelSession {
        if let existing = sessionStorage as? LanguageModelSession {
            return existing
        }
        let tools: [any Tool] = [
            OpenAppTool(status: onStatus),
            RunShellTool(status: onStatus),
            ListShortcutsTool(status: onStatus),
            RunShortcutTool(status: onStatus),
            ClipboardTool(status: onStatus),
            StartTimerTool(start: onTimer),
            PerformActionTool(perform: onAct),
        ]
        let created = LanguageModelSession(
            tools: tools,
            instructions: """
            You are Companion, a fast on-device macOS assistant. Use tools when asked to open apps, run shell commands (use $HOME instead of quoted ~), run shortcuts, use clipboard, start timers, or do character actions. Reply in 1-2 short sentences.
            """
        )
        sessionStorage = created
        return created
    }
    #endif

    func ask(_ prompt: String, completion: @escaping @MainActor (String) -> Void) {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            guard SystemLanguageModel.default.availability == .available else {
                Task { @MainActor in completion(self.statusNote) }
                return
            }
            let session = ensureSession()
            let previous = lastTask
            let task = Task {
                _ = await previous?.result
                while session.isResponding {
                    try? await Task.sleep(nanoseconds: 100_000_000)
                }
                do {
                    let response = try await session.respond(to: prompt)
                    let text = response.content.trimmingCharacters(in: .whitespacesAndNewlines)
                    await completion(text.isEmpty ? "Done." : text)
                } catch LanguageModelSession.GenerationError.guardrailViolation {
                    // Reset session so subsequent prompts aren't poisoned by the flagged turn.
                    await MainActor.run { self.sessionStorage = nil; self.prewarm() }
                    await completion("Apple's safety filter blocked that phrasing — try rewording.")
                } catch {
                    await completion("Apple Intelligence error: \(error.localizedDescription)")
                }
            }
            lastTask = task
            return
        }
        #endif
        Task { @MainActor in completion(self.statusNote) }
    }
}
