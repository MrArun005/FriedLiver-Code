import Foundation

/// Hearing from Claude Code when it finishes or needs you, wherever it runs (a terminal, VS Code, Antigravity).
/// Claude Code can run a command at those moments ("hooks", in its settings.json) and hands it what happened.
/// The Companion's hook is a tiny script that drops that into a folder of the Companion's own; the Companion
/// reads it, shows a notification, and deletes it. Nothing is sent anywhere.
public enum ClaudeHooks {
    /// What marks a hook as the Companion's inside Claude Code's settings, so it can be found and taken out again.
    public static let marker = "friedliver-companion-hook"
    public static let events = ["Stop", "Notification"]

    private static func quoted(_ text: String) -> String {
        "'" + text.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }

    /// The command Claude Code runs.
    public static func command(script: String) -> String {
        "sh \(quoted(script))"
    }

    /// The script: what Claude Code hands it on standard input becomes one file in `folder`, whole or not at all.
    public static func script(folder: String) -> String {
        """
        #!/bin/sh
        # \(marker): written by FriedLiver Companion. Tells the Companion that Claude Code finished or needs you.
        d=\(quoted(folder))
        umask 077
        mkdir -p "$d" || exit 0
        f="$d/$(date +%s)-$$.json"
        cat > "$f.part" && mv "$f.part" "$f"
        exit 0

        """
    }

    private static func isOurs(_ hook: Any) -> Bool {
        ((hook as? [String: Any])?["command"] as? String)?.contains(marker) == true
    }

    /// Whether Claude Code's settings already carry the Companion's hooks.
    public static func hasHooks(_ settings: [String: Any]) -> Bool {
        let hooks = settings["hooks"] as? [String: Any] ?? [:]
        return events.allSatisfy { event in
            (hooks[event] as? [Any] ?? []).contains { group in
                ((group as? [String: Any])?["hooks"] as? [Any] ?? []).contains(where: isOurs)
            }
        }
    }

    /// Claude Code's settings without the Companion's hooks; everything else is left exactly as it was.
    public static func removeHooks(_ settings: [String: Any]) -> [String: Any] {
        var out = settings
        guard var hooks = out["hooks"] as? [String: Any] else { return out }
        for (event, value) in hooks {
            guard let groups = value as? [Any] else { continue }
            let kept: [Any] = groups.compactMap { (group: Any) -> Any? in
                guard var one = group as? [String: Any], let list = one["hooks"] as? [Any] else { return group }
                let left = list.filter { !isOurs($0) }
                if left.isEmpty { return nil }
                one["hooks"] = left
                return one
            }
            if kept.isEmpty { hooks.removeValue(forKey: event) } else { hooks[event] = kept }
        }
        if hooks.isEmpty { out.removeValue(forKey: "hooks") } else { out["hooks"] = hooks }
        return out
    }

    /// Claude Code's settings with the Companion's hooks added (once); your own hooks stay, and run as before.
    public static func addHooks(_ settings: [String: Any], command: String) -> [String: Any] {
        var out = removeHooks(settings)
        var hooks = out["hooks"] as? [String: Any] ?? [:]
        for event in events {
            let ours: [String: Any] = ["hooks": [["type": "command", "command": command]]]
            hooks[event] = (hooks[event] as? [Any] ?? []) + [ours]
        }
        out["hooks"] = hooks
        return out
    }

    private static func replace(_ text: String, _ pattern: String, _ with: String, options: NSRegularExpression.Options = []) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: options) else { return text }
        return regex.stringByReplacingMatches(in: text, range: NSRange(text.startIndex..., in: text), withTemplate: with)
    }

    /// A few plain lines from an answer: markdown marks gone, code blocks named not shown, cut at a sentence when it can be.
    public static func summarise(_ text: String, max: Int = 240) -> String {
        var flat = text
        flat = replace(flat, "```[\\s\\S]*?```", " (code) ")
        flat = replace(flat, "`([^`]*)`", "$1")
        flat = replace(flat, "^\\s{0,3}#{1,6}\\s+", "", options: .anchorsMatchLines)
        flat = replace(flat, "\\*\\*([^*]+)\\*\\*", "$1")
        flat = replace(flat, "^\\s*[-*•]\\s+", "· ", options: .anchorsMatchLines)
        flat = replace(flat, "\\[([^\\]]+)\\]\\([^)]*\\)", "$1")
        flat = String(flat.unicodeScalars.map { $0.value < 32 || $0.value == 127 ? " " : Character($0) })
        flat = flat.split(whereSeparator: { $0 == " " }).joined(separator: " ")
        guard flat.count > max else { return flat }
        let cut = String(flat.prefix(max))
        let stops = [". ", "? ", "! "].compactMap { cut.range(of: $0, options: .backwards)?.lowerBound }
        if let stop = stops.max(), cut.distance(from: cut.startIndex, to: stop) > max / 2 {
            return String(cut[...stop])
        }
        let words = cut.split(separator: " ", omittingEmptySubsequences: false).dropLast()
        return words.joined(separator: " ") + "…"
    }

    /// The index of the window that shows a project: its folder's name in the title. Nil when none does.
    public static func window(for project: String, titles: [String]) -> Int? {
        let name = project.lowercased()
        guard !name.isEmpty else { return nil }
        return titles.firstIndex { $0.lowercased().contains(name) }
    }
}

/// What a hook file says, as the Companion uses it.
public struct ClaudeEvent: Equatable {
    public enum Kind: Equatable {
        case done
        case needsYou
    }

    public let kind: Kind
    /// The project's folder name.
    public let project: String
    public let session: String
    /// The few lines a notification shows, and the longer stretch it opens up to.
    public let text: String
    public let full: String

    public init(kind: Kind, project: String, session: String, text: String, full: String) {
        self.kind = kind
        self.project = project
        self.session = session
        self.text = text
        self.full = full
    }

    /// Nil for anything that is not one of the two moments the Companion listens for.
    public init?(hookFile: String) {
        guard let data = (try? JSONSerialization.jsonObject(with: Data(hookFile.utf8))) as? [String: Any],
              let cwd = data["cwd"] as? String, !cwd.isEmpty
        else { return nil }
        let folder = (cwd as NSString).lastPathComponent
        let project = folder.isEmpty ? "a project" : String(folder.prefix(60))
        let session = String((data["session_id"] as? String ?? "").prefix(80))
        switch data["hook_event_name"] as? String {
        case "Stop":
            if data["stop_hook_active"] as? Bool == true { return nil } // a hook is keeping it going: it has not finished
            let said = data["last_assistant_message"] as? String ?? ""
            let text = ClaudeHooks.summarise(said)
            self.init(kind: .done, project: project, session: session, text: text.isEmpty ? "It has finished." : text, full: text.isEmpty ? "It has finished." : ClaudeHooks.summarise(said, max: 1400))
        case "Notification":
            let message = data["message"] as? String ?? ""
            // A while after it finishes, Claude Code also says it is "waiting for your input": that it finished was already told.
            if message.range(of: "waiting for (your )?input", options: [.regularExpression, .caseInsensitive]) != nil { return nil }
            let text = ClaudeHooks.summarise(message)
            let shown = text.isEmpty ? "It is waiting for you." : text
            self.init(kind: .needsYou, project: project, session: session, text: shown, full: shown)
        default:
            return nil
        }
    }
}
