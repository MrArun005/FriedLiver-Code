import CoreGraphics
import Foundation

/// Maya at the top (Companion/OrbPanel.swift): a small dark glass orb at the top centre of the screen while the Companion
/// runs. Play starts listening; while she hears or works it is a stop square; the × at its top left stops everything; a
/// chip under it says what she is doing. The same states, words and dot colours as the Windows Companion's orb
/// (companion-cross/src/island.js view, island.html DOT). Everything here needs no window, so it is tested without one.
public enum Orb {
    /// The panel: wide enough for the type box beside the orb, tall enough for the chip under it (island.js WIDTH, HEIGHT).
    public static let width: CGFloat = 300
    public static let height: CGFloat = 84
    /// From the top of the visible screen, under the menu bar (island.js TOP).
    public static let top: CGFloat = 4
    /// After a stop from the orb, nothing listens again by itself for this long (the wake word still answers her name).
    public static let quietSeconds: TimeInterval = 30

    /// What she is doing, the busiest first: listening to you, talking, a task that needs you, a paused one, working,
    /// muted, waiting. `off`: the microphone or speech recognition was refused.
    public enum Mode: String, Equatable {
        case off, hearing, speaking, waiting, paused, working, muted, ready
    }

    /// What the Companion knows now.
    public struct Input {
        /// Talking can work: neither the microphone nor speech recognition was refused (Orb.voiceOk).
        public var voiceOk: Bool
        public var wakeOn: Bool
        public var muted: Bool
        /// The microphone hears a request now.
        public var hearing: Bool
        /// The voice's loudness, 0 to 1.
        public var level: Double
        /// An answer is being said aloud.
        public var speaking: Bool
        /// A request voice started runs in the editor.
        public var working: Bool
        /// The name she answers to.
        public var name: String
        /// The name alone wakes her ("Maya", not "Hey Maya").
        public var bare: Bool
        /// The editor's chats (AgentsWatcher), for a task that needs you, a paused one, or work going on.
        public var tasks: [AgentChat]

        public init(voiceOk: Bool = true, wakeOn: Bool = false, muted: Bool = false, hearing: Bool = false, level: Double = 0, speaking: Bool = false,
                    working: Bool = false, name: String = FirstRun.maya, bare: Bool = false, tasks: [AgentChat] = []) {
            self.voiceOk = voiceOk
            self.wakeOn = wakeOn
            self.muted = muted
            self.hearing = hearing
            self.level = level
            self.speaking = speaking
            self.working = working
            self.name = name
            self.bare = bare
            self.tasks = tasks
        }
    }

    /// What the orb shows.
    public struct View: Equatable {
        public let mode: Mode
        public let label: String
        /// 0 to 1: the orb swells a little with your voice while she hears.
        public let level: Double
        /// What a click on the play button does, for VoiceOver.
        public let micLabel: String
        /// A click on the chip brings the editor forward (a task needs you there).
        public let open: Bool

        /// Hearing, talking or working: the orb is a stop square, and the × shows.
        public var busy: Bool { [.hearing, .speaking, .working, .waiting, .paused].contains(mode) }
    }

    /// The busiest state wins (island.js view).
    public static func view(_ s: Input) -> View {
        let name = s.name.isEmpty ? FirstRun.maya : s.name
        let said = s.bare ? "“\(name)”" : "“Hey \(name)”"
        let level = max(0, min(1, s.level.isFinite ? s.level : 0))
        let waiting = s.tasks.first { $0.state == "waiting" }
        let paused = s.tasks.filter { $0.state == "paused" }.count
        let running = s.tasks.filter { $0.state == "working" }.count
        let queued = s.tasks.filter { $0.state == "queued" }.count
        func make(_ mode: Mode, _ label: String, level: Double = 0, mic: String = "Talk now", open: Bool = false) -> View {
            View(mode: mode, label: label, level: level, micLabel: mic, open: open)
        }
        if !s.voiceOk { return make(.off, "Voice is off · Set Up Maya…", mic: "Set up Maya") }
        if s.hearing { return make(.hearing, "Listening…", level: level, mic: "Send what I said") }
        if s.speaking { return make(.speaking, "\(name) is talking") }
        if let waiting {
            return make(.waiting, "\(waiting.agent.isEmpty ? "An agent" : waiting.agent) needs you: \(waiting.ask.isEmpty ? waiting.title : waiting.ask)", open: true)
        }
        if paused > 0 { return make(.paused, "Paused · you took over") }
        if s.working || running + queued > 0 {
            let all = running + queued
            let what = all > 1 ? "\(all) tasks working" : "Working on it"
            return make(.working, queued > 0 ? "\(what) · \(queued) queued" : what)
        }
        if s.wakeOn, s.muted { return make(.muted, "Muted", mic: "Listen again and talk now") }
        if s.wakeOn { return make(.ready, "Say \(said)") }
        return make(.ready, "Click to talk")
    }

    /// The state's dot, as 0xRRGGBB: listening blue, talking light blue, working white, needs you amber, paused grey,
    /// muted darker grey, off red, waiting for you a quiet grey (island.html DOT).
    public static func dot(_ mode: Mode) -> UInt32 {
        switch mode {
        case .hearing: return 0x3B82F6
        case .speaking: return 0x60A5FA
        case .working: return 0xF4F4F5
        case .waiting: return 0xF59E0B
        case .paused: return 0xA1A1AA
        case .muted: return 0x71717A
        case .off: return 0xE5484D
        case .ready: return 0x8B8D93
        }
    }

    /// The chip under the orb: its words, its dot, and whether it shows.
    public struct Chip: Equatable {
        public let text: String
        public let dot: UInt32
        public let shown: Bool
    }

    /// With only the orb on screen, the chip is where she says things: the words as you speak them, a short note (what
    /// the character would have said in its bubble), else the state. After a stop, while the type box is open, it says so.
    /// It shows while she is busy, while the pointer is over her, while typing, or with a note (island.html render).
    public static func chip(_ view: View, words: String = "", note: String = "", typing: Bool = false, over: Bool = false) -> Chip {
        let note = !view.busy && !typing ? note : ""
        let heard = words.trimmingCharacters(in: .whitespacesAndNewlines)
        let text: String
        if typing {
            text = "Stopped · Type or restart"
        } else if view.mode == .hearing, !heard.isEmpty {
            text = "“\(heard)”"
        } else if !note.isEmpty {
            text = note
        } else {
            text = view.mode == .ready ? "Idle · \(view.label)" : view.label
        }
        return Chip(text: text, dot: typing ? dot(.ready) : dot(view.mode), shown: view.busy || over || typing || !note.isEmpty)
    }

    /// Talking can work unless the microphone or speech recognition was refused or is locked. Not asked yet still can:
    /// a click on play asks macOS.
    public static func voiceOk(microphone: FirstRun.Access, speech: FirstRun.Access) -> Bool {
        ![microphone, speech].contains { $0 == .denied || $0 == .restricted }
    }

    /// Only Maya (Hide the Character): on unless the person turned it off, so an install from before it existed has it on too.
    public static func onlyMaya(saved: Bool?) -> Bool { saved ?? true }

    /// The name the wake word follows when the person has not named it: Maya while only she shows, else the character's.
    public static func followName(onlyMaya: Bool, character: String) -> String { onlyMaya ? FirstRun.maya : character }

    /// Stopped from the orb this recently: nothing listens again by itself (Keep Listening waits).
    public static func quiet(stoppedAt: Date?, now: Date) -> Bool {
        guard let stoppedAt else { return false }
        let since = now.timeIntervalSince(stoppedAt)
        return since >= 0 && since < quietSeconds
    }

    /// Where the panel starts on a screen: centred at the top of what is visible (under the menu bar).
    public static func topCentre(_ visible: CGRect) -> CGPoint {
        CGPoint(x: (visible.midX - width / 2).rounded(), y: (visible.maxY - top - height).rounded())
    }

    /// Where the panel goes: where the person dragged it, kept whole on the screen it is over, when that spot is still on a
    /// screen; else the top centre of the main screen. `screens`: each screen's whole frame and the part that is visible.
    public static func origin(saved: CGPoint?, screens: [(frame: CGRect, visible: CGRect)], main: CGRect) -> CGPoint {
        guard let saved, saved.x.isFinite, saved.y.isFinite else { return topCentre(main) }
        let centre = CGPoint(x: saved.x + width / 2, y: saved.y + height / 2)
        guard let screen = screens.first(where: { $0.frame.contains(centre) }) else { return topCentre(main) }
        return Geometry.clamp(saved, size: CGSize(width: width, height: height), to: screen.visible)
    }
}
