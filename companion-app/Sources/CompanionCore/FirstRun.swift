import Foundation

/// The Companion's first launch (docs/SYSTEM-CONTROL.md, "First-run setup"): the wake word ("Hey Maya") on or off, and
/// the microphone and speech recognition, each with its live state and a button; then FriedLiver's own setup picks the
/// agent and app control and tries it. The same rules as companion-cross/src/setup.js.
///
/// Shared with FriedLiver through ~/.friedliver/companion/setup.json (the editor's setupShare.ts writes and reads it
/// too): the newer choice wins. It holds the helper's look (a built-in character: the small helper with the tools),
/// whether the wake word listens, and Maya's name (for a Companion from before she was the only one); nothing else: it
/// can't approve anything. The look never names her: she is Maya, always.
public enum FirstRun {
    /// The shared choice.
    public struct Shared: Equatable {
        public let character: String
        public let wake: Bool
        /// Milliseconds since 1970, as the editor writes it.
        public let at: Double
        public let by: String
        /// "Maya", as every writer now writes it (a Companion from before takes it as its wake word); else nil. It
        /// changes nothing here: she is always Maya, and her name alone always wakes her.
        public let name: String?

        public init(character: String, wake: Bool, at: Double, by: String, name: String? = nil) {
            self.character = character
            self.wake = wake
            self.at = at
            self.by = by
            self.name = name == FirstRun.maya ? FirstRun.maya : nil
        }
    }

    /// Her name, the only one the Companion answers to (firstRun.ts MAYA, companion-cross/src/wake.js MAYA).
    public static let maya = "Maya"

    public static let relativePath = ".friedliver/companion/setup.json"
    public static let editorSetup = "friedliver://friedliver.friedliver-agents/setup"

    /// The file, checked: a built-in look, a boolean, a time; anything else is nil.
    public static func parse(_ data: Data) -> Shared? {
        guard data.count <= 4096,
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (object["v"] as? NSNumber)?.intValue == 1,
              let character = object["character"] as? String, Cast.names.contains(character),
              let wake = object["wake"] as? Bool,
              let at = (object["at"] as? NSNumber)?.doubleValue, at.isFinite else { return nil }
        // A JSON number is also an NSNumber holding a Bool: only a real true or false counts.
        guard let raw = object["wake"] as? NSNumber, CFGetTypeID(raw) == CFBooleanGetTypeID() else { return nil }
        return Shared(character: character, wake: wake, at: at, by: object["by"] as? String == "companion" ? "companion" : "editor",
                      name: object["name"] as? String)
    }

    public static func encode(_ s: Shared) -> Data {
        var object: [String: Any] = ["v": 1, "character": s.character, "wake": s.wake, "at": s.at, "by": "companion"]
        if let name = s.name { object["name"] = name }
        return (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data()
    }

    /// A newer choice than the one last taken, else nil.
    public static func newer(_ shared: Shared?, than lastAt: Double) -> Shared? {
        guard let shared, shared.at > lastAt else { return nil }
        return shared
    }

    /// Shown on launch until finished once; never in the command-line checks (they have no window).
    public static func shouldShow(done: Bool, arguments: [String]) -> Bool {
        !done && !arguments.contains(where: { $0.hasSuffix("-check") && $0.hasPrefix("--") })
    }

    /// A permission as macOS reports it to the app.
    public enum Access: Equatable {
        case granted, denied, notAsked, restricted
    }

    /// What its row offers: ask macOS (the first time: its own prompt adds the Companion to the list), open the pane
    /// (once refused: only the person can turn it on there), or nothing (granted, or locked by a profile).
    public enum Offer: Equatable {
        case none, ask, openSettings
    }

    public static func offer(_ access: Access) -> Offer {
        switch access {
        case .granted, .restricted: return .none
        case .notAsked: return .ask
        case .denied: return .openSettings
        }
    }

    public static func words(_ access: Access) -> String {
        switch access {
        case .granted: return "✓ Allowed"
        case .denied: return "Off"
        case .notAsked: return "Not asked yet"
        case .restricted: return "Blocked by a profile"
        }
    }

    public static let microphonePane = "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"
    public static let speechPane = "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition"

    /// Talking needs both; typing works without either.
    public static func voiceReady(microphone: Access, speech: Access) -> Bool {
        microphone == .granted && speech == .granted
    }

    /// What talking to Maya needs that is missing now.
    public enum Need: String, Equatable {
        case microphone, speech, wayToCall
    }

    /// Missing now: the microphone or speech recognition not allowed (not asked yet, or refused; one locked by a profile
    /// is left out: only its administrator can change it), or no way to call her (the wake word off and no talk shortcut).
    public static func missing(microphone: Access, speech: Access, wakeOn: Bool, shortcut: Bool) -> [Need] {
        var needs: [Need] = []
        if microphone == .notAsked || microphone == .denied { needs.append(.microphone) }
        if speech == .notAsked || speech == .denied { needs.append(.speech) }
        if !wakeOn && !shortcut { needs.append(.wayToCall) }
        return needs
    }

    /// The setup's line for what is missing, or nil when nothing is.
    public static func missingLine(_ needs: [Need]) -> String? {
        guard !needs.isEmpty else { return nil }
        let words = needs.map { need -> String in
            switch need {
            case .microphone: return "the microphone"
            case .speech: return "speech recognition"
            case .wayToCall: return "a way to call her (the wake word, or a talk shortcut)"
            }
        }
        return "Maya still needs \(words.joined(separator: ", "))."
    }

    /// The setup opens by itself at launch: the first time, and afterwards whenever something talking needs is missing.
    /// At most once a launch (`openedThisLaunch`), never while the person is talking to her, never in the command-line
    /// checks (shouldShow) or a picture made for CI (`demo`).
    public static func shouldOpen(done: Bool, arguments: [String], missing: [Need], talking: Bool, openedThisLaunch: Bool, demo: Bool) -> Bool {
        guard !openedThisLaunch, !talking, !demo else { return false }
        return shouldShow(done: done, arguments: arguments) || (!missing.isEmpty && shouldShow(done: false, arguments: arguments))
    }
}
