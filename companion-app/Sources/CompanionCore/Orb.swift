import CoreGraphics
import Foundation

/// Maya at the top (Companion/OrbPanel.swift): a compact voice button at the top centre of the screen while the
/// Companion runs. Its bars give way to play under the pointer, which starts listening; while she hears or works it is a
/// stop square; the × at its top left stops everything; a chip under it says what she is doing, and under the pointer
/// a type box takes the chip's place. The same states, words and colours as the Windows Companion's (companion-cross/
/// src/island.js view, island.html). Everything here needs no window, so it is tested without one.
public enum Orb {
    /// The panel: wide enough for the type box under the button, tall enough for it or the chip (island.js WIDTH, HEIGHT).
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
        public var busy: Bool { Orb.isBusy(mode) }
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

    /// Hearing, talking or working (Orb.View.busy).
    public static func isBusy(_ mode: Mode) -> Bool { [.hearing, .speaking, .working, .waiting, .paused].contains(mode) }

    /// Whether the type box closes, as her state goes from `before` to `now` while you type: a task that newly needs you
    /// (a waiting request, or a different one: its words changed), she starts hearing you, or a request starts while she
    /// was idle. The button and the chip then show it; the draft stays in the box for when it opens again. Late progress
    /// of what runs, an answer said aloud ("Stopped."), and what a stop leaves behind (hearing or talking giving way to the
    /// work still going) never close it, so the box a stop opens stays (Windows' island.html, the owner's rule).
    public static func closesTypeBox(before: View, now: View) -> Bool {
        switch now.mode {
        case .waiting: return before.mode != .waiting || before.label != now.label
        case .hearing: return before.mode != .hearing
        case .working, .paused: return !before.busy
        case .speaking, .muted, .ready, .off: return false
        }
    }

    /// The chip under the orb: its words, its dot, and whether it shows.
    public struct Chip: Equatable {
        public let text: String
        public let dot: UInt32
        public let shown: Bool
    }

    /// With only the orb on screen, the chip is where she says things: the words as you speak them, a short note (what
    /// the character would have said in its bubble), else the state in a word or two ("ready", "muted"). It shows while
    /// she is busy, and while she is not unless the pointer is over her; never while you type (the type box stands
    /// there then). Its words and dot are always her real state, so they are right the moment the box closes
    /// (island.html render, idleLine).
    public static func chip(_ view: View, words: String = "", note: String = "", typing: Bool = false, over: Bool = false) -> Chip {
        let mode = view.mode
        let busy = isBusy(mode)
        let note = !busy && !typing ? note : ""
        let heard = words.trimmingCharacters(in: .whitespacesAndNewlines)
        let text: String
        if mode == .hearing, !heard.isEmpty {
            text = "“\(heard)”"
        } else if !note.isEmpty {
            text = note
        } else {
            text = mode == .ready ? "ready" : mode == .muted ? "muted" : view.label
        }
        return Chip(text: text, dot: dot(mode), shown: !typing && (busy || !over))
    }

    /// What the voice button shows: its five bars, play, the stop square, or the stop square as an outline (paused).
    public enum Face: Equatable {
        case bars, play, stop, hollowStop
    }

    /// The voice button (island.html #orb): its face; `live`, the bars mint and moving with your voice (listening,
    /// talking); `progress`, the short line travelling along its bottom (working); `amber`, its icon and edge (a task
    /// needs you); `dim`, a faded play (muted, voice off).
    public struct Button: Equatable {
        public let face: Face
        public let live: Bool
        public let progress: Bool
        public let amber: Bool
        public let dim: Bool
    }

    /// Resting, the bars; under the pointer (`onButton`) they give way to what a click does: play when idle, the stop
    /// square while she listens. While she works, the stop square; paused, its outline; muted or off, a faded play.
    /// While you type, a click talks instead (never a stop), so the bars, and play under the pointer; its colours and
    /// working line still say what she does: amber while a task needs you, never made to look idle.
    public static func button(_ view: View, typing: Bool = false, onButton: Bool = false) -> Button {
        let mode = view.mode
        let listen = mode == .hearing || mode == .speaking
        let work = mode == .working || mode == .waiting || mode == .paused
        let dim = mode == .muted || mode == .off
        let face: Face
        if typing {
            face = onButton || dim ? .play : .bars
        } else if listen {
            face = onButton ? .stop : .bars
        } else if work {
            face = mode == .paused ? .hollowStop : .stop
        } else if dim {
            face = .play
        } else {
            face = onButton ? .play : .bars
        }
        return Button(face: face, live: listen, progress: mode == .working, amber: mode == .waiting, dim: dim)
    }

    /// What VoiceOver says the button does: stop her while she is busy; from the type box, talk instead; else its own.
    public static func buttonLabel(_ view: View, typing: Bool) -> String {
        typing ? "Talk instead" : view.busy ? "Stop Maya" : view.micLabel
    }

    /// The type box under the button: while you type, and under the pointer while she is idle (it takes the chip's place).
    public static func typeBox(_ view: View, typing: Bool, over: Bool) -> Bool {
        typing || (over && !view.busy)
    }

    /// The × at the button's top left (it stops her at once): under the pointer, while she is busy, while you type.
    public static func closeShown(_ view: View, typing: Bool, over: Bool) -> Bool {
        over || typing || view.busy
    }

    /// Escape, the × or a line sent closes the box even under the pointer (Escape and the × throw the draft away). It
    /// stays shut while the pointer stays over her, until the pointer moves on the button again (`moved`: it is not where
    /// it was a moment ago) or leaves her; then the pointer opens it as before (island.html: Escape, then a fresh move
    /// over the voice button). The pointer counts as over her only while it is not shut.
    public static func stillShut(_ shut: Bool, over: Bool, onButton: Bool, moved: Bool) -> Bool {
        shut && over && !(onButton && moved)
    }

    /// The box's words once FriedLiver answered a send, and the box closes: taken (`ok`), they go; not taken, they stay
    /// for another try. Nil when the words changed since it was sent (more typed, or Escape or the × threw them away):
    /// the words and the box are left as they are.
    public static func afterSend(_ draft: String, sent: String, ok: Bool) -> String? {
        guard draft == sent else { return nil }
        return ok ? "" : draft
    }

    /// Said once under the orb on the first launch with only her showing: short, so it fits the chip.
    public static let introNote = "Click to talk · Set Up Maya… in the menu bar"

    /// Where the setup window opens: centred on the visible screen, unless that puts it over the orb's panel (whose
    /// chip would then cover its heading); then just below the orb, else just above it, kept on the screen.
    public static func setupOrigin(size: CGSize, visible: CGRect, orb: CGRect?) -> CGPoint {
        let gap: CGFloat = 12
        let centred = CGPoint(x: (visible.midX - size.width / 2).rounded(), y: (visible.midY - size.height / 2).rounded())
        guard let orb, !orb.isEmpty, CGRect(origin: centred, size: size).intersects(orb.insetBy(dx: -gap, dy: -gap)) else {
            return Geometry.clamp(centred, size: size, to: visible)
        }
        let below = CGPoint(x: centred.x, y: orb.minY - gap - size.height)
        if below.y >= visible.minY { return Geometry.clamp(below, size: size, to: visible) }
        let above = CGPoint(x: centred.x, y: orb.maxY + gap)
        if above.y + size.height <= visible.maxY { return Geometry.clamp(above, size: size, to: visible) }
        return Geometry.clamp(below, size: size, to: visible)
    }

    /// Talking can work unless the microphone or speech recognition was refused or is locked. Not asked yet still can:
    /// a click on play asks macOS.
    public static func voiceOk(microphone: FirstRun.Access, speech: FirstRun.Access) -> Bool {
        ![microphone, speech].contains { $0 == .denied || $0 == .restricted }
    }

    /// The helper hidden, only the orb ("onlyMaya", stored as when the switch said Only Maya): on unless the person ticked
    /// Show the Helper (capture, copy, read), or turned Only Maya off before; an install from before it existed has it on
    /// too. It never changes the wake word: that is Maya, always.
    public static func onlyMaya(saved: Bool?) -> Bool { saved ?? true }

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
