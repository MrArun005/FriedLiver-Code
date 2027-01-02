import CoreGraphics
import Foundation

/// Maya at the top (Companion/OrbPanel.swift): a compact voice button at the top centre of the screen while the
/// Companion runs. Its bars give way to play under the pointer, which starts listening; while she hears or works it is a
/// stop square; the × at its top left stops everything; under the pointer a type box opens under it, and a chip says what
/// she is doing when there is something to say (under the box while it is open). The same states, words and colours as
/// the Windows Companion's (companion-cross/src/island.js view, island.html). Everything here needs no window, so it is
/// tested without one.
public enum Orb {
    /// Maya's own sign, her five voice bars standing as an M: where each starts and ends, from the top, of 1.
    public static let mark: [(top: CGFloat, bottom: CGFloat)] = [(0, 1), (0.09, 0.53), (0.34, 0.78), (0.09, 0.53), (0, 1)]
    /// The app a click on the chip opens: FriedLiver, or Maya's own (maya-app).
    public static var home = "FriedLiver"
    /// The panel: wide enough for the type box under the button, tall enough for the box and, under it, the chip (a task
    /// that needs you stays in sight while you type) (island.js WIDTH, HEIGHT).
    public static let width: CGFloat = 300
    public static let height: CGFloat = 106
    /// The type box's width (island.js BOX): the panel may go past a screen's side by its see-through margin.
    public static let box: CGFloat = 244
    /// From the top of the visible screen, under the menu bar (island.js TOP).
    public static let top: CGFloat = 4
    /// After a stop from the orb, nothing listens again by itself for this long (the wake word still answers her name).
    public static let quietSeconds: TimeInterval = 30
    /// The type box fades in this long (island.html `reveal`, 180 ms); with Reduce Motion, at once. It closes at once.
    public static let revealSeconds: TimeInterval = 0.18
    /// The pointer may be off her this long (crossing the gap to the box) before the box closes (island.html LEAVE_MS).
    public static let leaveSeconds: TimeInterval = 0.18
    /// How long "Done" shows once she is idle again, and how long it may wait for that (she says the answer first)
    /// (island.js ACK_MS, ACK_WAIT_MS).
    public static let ackSeconds: TimeInterval = 2.5
    public static let ackWaitSeconds: TimeInterval = 60
    /// A second Escape within this of the first stops her, as the × does; the panel keeps the keyboard this long after
    /// the first, so the second can reach it (island.html ESC_MS, 600 ms).
    public static let escapeSeconds: TimeInterval = 0.6
    /// The chip while a line typed in the box is on its way, until FriedLiver answers (island.html sendLabel).
    public static let sendingLine = "Sending…"

    /// What she is doing, the busiest first: listening to you, talking, a task that needs you, a paused one, working,
    /// done a moment ago, muted, waiting. `off`: the microphone or speech recognition was refused.
    public enum Mode: String, Equatable {
        case off, hearing, speaking, waiting, paused, working, done, muted, ready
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
        /// The acknowledgement to show while she is idle ("Done", Orb.ackNow), or empty.
        public var ack: String
        /// The person said "wait": the work waits for "go on".
        public var held = false

        public init(voiceOk: Bool = true, wakeOn: Bool = false, muted: Bool = false, hearing: Bool = false, level: Double = 0, speaking: Bool = false,
                    working: Bool = false, name: String = FirstRun.maya, bare: Bool = false, tasks: [AgentChat] = [], ack: String = "", held: Bool = false) {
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
            self.ack = ack
            self.held = held
        }
    }

    /// What the orb shows.
    public struct View: Equatable {
        public let mode: Mode
        public let label: String
        /// 0 to 1: the bars follow your voice while she hears.
        public let level: Double
        /// What a click on the play button does, for VoiceOver.
        public let micLabel: String
        /// A click on the chip brings the editor forward (a task is there: working, queued, paused, or one that needs you).
        public let open: Bool
        /// The word on the chip for what that click is for: "Answer" (a task needs you), "Resume" (paused); else empty.
        public let act: String

        public init(mode: Mode, label: String, level: Double, micLabel: String, open: Bool, act: String = "") {
            self.mode = mode
            self.label = label
            self.level = level
            self.micLabel = micLabel
            self.open = open
            self.act = act
        }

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
        // A working task's own line (the editor's `doing`: "Looking it up in …", "Back to …"), shown while it is the
        // only one (island.js tasksNow).
        let doing = s.tasks.first { $0.state == "working" && !$0.doing.isEmpty }?.doing ?? ""
        func make(_ mode: Mode, _ label: String, level: Double = 0, mic: String = "Talk now", open: Bool = false, act: String = "") -> View {
            View(mode: mode, label: label, level: level, micLabel: mic, open: open, act: act)
        }
        if !s.voiceOk { return make(.off, "Voice is off · Set Up Maya…", mic: "Set up Maya") }
        if s.hearing { return make(.hearing, "Listening…", level: level, mic: "Send what I said") }
        if s.speaking { return make(.speaking, "\(name) is talking") }
        if s.held { return make(.paused, "Waiting · say “go on” or “stop”") }
        if let waiting {
            return make(.waiting, "\(waiting.agent.isEmpty ? "An agent" : waiting.agent) needs you: \(waiting.ask.isEmpty ? waiting.title : waiting.ask)",
                        open: true, act: "Answer")
        }
        // Paused work goes on when you allow its next step in the editor (or by itself once you leave mouse and keys alone).
        if paused > 0 { return make(.paused, "Paused · you took over", open: true, act: "Resume") }
        if s.working || running + queued > 0 {
            let all = running + queued
            let what = all > 1 ? "\(all) tasks working" : doing.isEmpty ? "Working on it" : doing
            return make(.working, queued > 0 ? "\(what) · \(queued) queued" : what, open: all > 0)
        }
        let ack = s.ack.trimmingCharacters(in: .whitespacesAndNewlines)
        if !ack.isEmpty { return make(.done, ack) }
        if s.wakeOn, s.muted { return make(.muted, "Muted", mic: "Listen again and talk now") }
        if s.wakeOn { return make(.ready, "Say \(said)") }
        return make(.ready, "Click to talk")
    }

    /// The state's dot, as 0xRRGGBB: listening blue, talking light blue, working white, needs you amber, paused grey,
    /// done mint, muted darker grey, off red, waiting for you a quiet grey (island.html DOT).
    public static func dot(_ mode: Mode) -> UInt32 {
        switch mode {
        case .hearing: return 0x3B82F6
        case .speaking: return 0x60A5FA
        case .working: return 0xF4F4F5
        case .waiting: return 0xF59E0B
        case .paused: return 0xA1A1AA
        case .done: return 0x89EFCF
        case .muted: return 0x71717A
        case .off: return 0xE5484D
        case .ready: return 0x8B8D93
        }
    }

    /// Hearing, talking or working (Orb.View.busy).
    public static func isBusy(_ mode: Mode) -> Bool { [.hearing, .speaking, .working, .waiting, .paused].contains(mode) }

    /// Whether the type box closes, as her state goes from `before` to `now` while you type: a task that newly needs you
    /// (a waiting request, or a different one: its words changed), she starts hearing you, or a request starts while she
    /// was idle. The box then stays shut under the pointer and the chip shows it; the draft stays in the box for when it
    /// opens again. Late progress of what runs, an answer said aloud ("Stopped."), "Done", and what a stop leaves behind
    /// (hearing or talking giving way to the work still going) never close it, so the box a stop opens stays (Windows'
    /// island.html `started`, the owner's rule).
    public static func closesTypeBox(before: View, now: View) -> Bool {
        switch now.mode {
        case .waiting: return before.mode != .waiting || before.label != now.label
        case .hearing: return before.mode != .hearing
        case .working, .paused: return !before.busy
        case .speaking, .done, .muted, .ready, .off: return false
        }
    }

    /// The chip under the orb: its words, its dot, whether it shows, and what a click on it does.
    public struct Chip: Equatable {
        public let text: String
        public let dot: UInt32
        public let shown: Bool
        /// The word for what a click does ("Answer", "Resume"), shown at its end; else empty.
        public let act: String
        /// A click on it brings the editor forward (a task is there to go to).
        public let opens: Bool

        public init(text: String, dot: UInt32, shown: Bool, act: String = "", opens: Bool = false) {
            self.text = text
            self.dot = dot
            self.shown = shown
            self.act = act
            self.opens = opens
        }

        /// What VoiceOver says for it: where a click takes you, when it does (island.html chipLabel).
        public var spokenLabel: String { opens ? "\(text). \(act.isEmpty ? "Open" : act) in \(Orb.home)" : text }
    }

    /// With only the orb on screen, the chip is where she says things: the words as you speak them, what she is doing, a
    /// short note (what the character would have said in its bubble) while she is idle, "Done" a moment after a request,
    /// "muted", or why voice is off. Idle with nothing to say, there is no chip: only the bars. It shows under the type box
    /// while that is open (island.html look). `sending`: a line typed in the box is on its way, so the chip says
    /// "Sending…" until FriedLiver answers, unless she hears you or a task needs you or is paused (their line, and its
    /// click, matter more).
    public static func chip(_ view: View, words: String = "", note: String = "", sending: Bool = false) -> Chip {
        let mode = view.mode
        if sending, mode != .hearing, mode != .waiting, mode != .paused {
            return Chip(text: sendingLine, dot: dot(mode), shown: true)
        }
        let busy = isBusy(mode)
        let note = busy ? "" : note.trimmingCharacters(in: .whitespacesAndNewlines)
        let heard = words.trimmingCharacters(in: .whitespacesAndNewlines)
        let text: String
        if mode == .hearing {
            text = heard.isEmpty ? view.label : "“\(heard)”"
        } else if busy {
            text = view.label
        } else if !note.isEmpty {
            text = note
        } else if mode == .done || mode == .off {
            text = view.label
        } else if mode == .muted {
            text = "muted"
        } else {
            text = ""
        }
        let shown = !text.isEmpty
        return Chip(text: text, dot: dot(mode), shown: shown, act: shown ? view.act : "", opens: shown && view.open)
    }

    /// What VoiceOver announces as it changes: what she is doing, never each word as it is heard (island.html `live`).
    public static func spoken(_ view: View, chip: Chip) -> String {
        view.mode == .hearing ? view.label : chip.text
    }

    /// The type box's hint: mid-task, what is typed goes to the running request (the editor adds it, or queues it after
    /// this step) (island.html placeholder).
    public static func placeholder(_ mode: Mode) -> String {
        switch mode {
        case .paused: return "Say how to go on…"
        case .working, .waiting, .speaking: return "Add to it or correct it…"
        default: return "Ask Maya…"
        }
    }

    /// What the voice button shows: its five bars, play, the stop square, or the stop square as an outline (paused).
    public enum Face: Equatable {
        case bars, play, stop, hollowStop
    }

    /// The voice button (island.html #orb): its face; `live`, the bars mint and moving with your voice (listening,
    /// talking); `progress`, the short line travelling along its bottom (working); `amber`, its icon and edge (a task
    /// needs you); `dim`, a faded play (muted, voice off); `done`, the bars mint and still (a request just ended).
    public struct Button: Equatable {
        public let face: Face
        public let live: Bool
        public let progress: Bool
        public let amber: Bool
        public let dim: Bool
        public let done: Bool

        public init(face: Face, live: Bool, progress: Bool, amber: Bool, dim: Bool, done: Bool = false) {
            self.face = face
            self.live = live
            self.progress = progress
            self.amber = amber
            self.dim = dim
            self.done = done
        }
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
        return Button(face: face, live: listen, progress: mode == .working, amber: mode == .waiting, dim: dim, done: mode == .done)
    }

    /// Each bar's weight: how far it follows your voice (island.html .bars i --w: the middle one the most).
    public static let barWeights: [Double] = [0.7, 0.85, 1, 0.8, 0.7]

    /// Each bar's height as a share of its own, while she hears you: 0.4 at silence up to 0.4 + 0.6 × its weight at the
    /// loudest, on top of its beat; whole otherwise (island.html `.hearing .bars i { scale: 1 calc(.4 + .6 * level * w) }`).
    public static func barScales(_ view: View) -> [Double] {
        guard view.mode == .hearing else { return barWeights.map { _ in 1 } }
        return barWeights.map { 0.4 + 0.6 * view.level * $0 }
    }

    /// What VoiceOver says the button does: stop her while she is busy; from the type box, talk instead; else its own.
    public static func buttonLabel(_ view: View, typing: Bool) -> String {
        typing ? "Talk instead" : view.busy ? "Stop Maya" : view.micLabel
    }

    /// The type box under the button: while you type, and under the pointer, also while she works, waits, is paused or
    /// talks (for a correction or a follow-up); never while she hears you (the chip has your words then) (island.html look).
    public static func typeBox(_ view: View, typing: Bool, over: Bool) -> Bool {
        view.mode != .hearing && (typing || over)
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

    /// Still over her: the pointer is on her, or left her less than `leaveSeconds` ago (crossing the gap between the
    /// button and the box, or the box and the chip). `lastOn`: the last time it was on her, with the box not shut.
    public static func stillOver(on: Bool, lastOn: Date?, now: Date) -> Bool {
        if on { return true }
        guard let lastOn else { return false }
        let since = now.timeIntervalSince(lastOn)
        return since >= 0 && since < leaveSeconds
    }

    /// The box's words once FriedLiver answered a send, and the box closes: taken (`ok`), they go; not taken, they stay
    /// for another try. Nil when the words changed since it was sent (more typed, or Escape or the × threw them away):
    /// the words and the box are left as they are.
    public static func afterSend(_ draft: String, sent: String, ok: Bool) -> String? {
        guard draft == sent else { return nil }
        return ok ? "" : draft
    }

    /// Escape again within `escapeSeconds` of the first (`firstAt`; nil when the keyboard went back since, or there was
    /// none): she stops, as the × does (island.html key: `now - escAt <= ESC_MS`).
    public static func secondEscape(firstAt: Date?, now: Date) -> Bool {
        guard let firstAt else { return false }
        let since = now.timeIntervalSince(firstAt)
        return since >= 0 && since <= escapeSeconds
    }

    /// Whether a request voice started is working, for the orb, after this reply from the editor: started or sent, until
    /// its answer is said, a stop, done or an error (island.js workingAfter). The editor says a finished request's line
    /// ("Done. The PDF is open.") before its `done` (host/voiceRun.ts `finished`), so "Done" shows once that is said, not
    /// a turn later. The session shortcut keeps its own rule (VoiceSession.running: until a stop, done or an error).
    public static func workingAfter(_ working: Bool, reply: VoiceReply) -> Bool {
        switch reply {
        case .started, .sent: return true
        case .said, .stopped, .done, .error: return false
        default: return working
        }
    }

    /// "Done" after a request ran: its words, when it was due, and when it began to show (nil: not yet).
    public struct Ack: Equatable {
        public let text: String
        public let at: Date
        public let shown: Date?

        public init(text: String = "Done", at: Date, shown: Date? = nil) {
            self.text = text
            self.at = at
            self.shown = shown
        }
    }

    /// The acknowledgement after a reply from the editor; `wasWorking`: a request voice started ran before this reply. A
    /// request that ran and was answered, or whose turn is done, is acknowledged; a new request, words added to one, a
    /// stop or an error drop it; anything else leaves it (island.js ackAfter).
    /// `undone`: the answer says that something was not done, or asks: no "Done" for it.
    public static func ackAfter(_ ack: Ack?, wasWorking: Bool, reply: VoiceReply, undone: Bool = false, now: Date) -> Ack? {
        if undone { return nil }
        switch reply {
        case .started, .sent, .stopped, .error: return nil
        case .said: return wasWorking ? ack ?? Ack(at: now) : ack
        case .done: return ack ?? Ack(at: now)
        default: return ack
        }
    }

    /// The acknowledgement to show now, and what to keep: shown for `ackSeconds` from the moment she is idle again (not
    /// while she is still busy, saying the answer), dropped if busy again after it showed or never idle within
    /// `ackWaitSeconds` (island.js ackNow).
    public static func ackNow(_ ack: Ack?, busy: Bool, now: Date) -> (ack: Ack?, text: String) {
        guard let ack else { return (nil, "") }
        if let shown = ack.shown {
            return !busy && now.timeIntervalSince(shown) < ackSeconds ? (ack, ack.text) : (nil, "")
        }
        if now.timeIntervalSince(ack.at) > ackWaitSeconds { return (nil, "") }
        if busy { return (ack, "") }
        return (Ack(text: ack.text, at: ack.at, shown: now), ack.text)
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

    /// Where the panel may be on a screen's visible part (macOS's coordinates, y up): the button, the type box and the
    /// chip all on it (they open under the button, so near the bottom it stops a panel's height short), its top never
    /// above the visible part's (under the menu bar); its see-through sides may go past the screen's edges, by as much as
    /// they are wider than the box (island.js clampTo).
    public static func clampTo(_ at: CGPoint, visible: CGRect) -> CGPoint {
        let slack = (width - box) / 2
        let x = min(max(at.x, visible.minX - slack), visible.maxX - width + slack)
        let y = min(max(at.y, visible.minY), visible.maxY - height)
        return CGPoint(x: x.rounded(), y: y.rounded())
    }

    /// Where the panel goes while it is dragged to `want`: kept on the screen under the top of its button (the one
    /// nearest that point, when none is under it), with room under it for the box and the chip (island.js: the display
    /// nearest the button, then clampTo). `screens`: each screen's whole frame and the part that is visible.
    public static func dragged(to want: CGPoint, screens: [(frame: CGRect, visible: CGRect)], main: CGRect) -> CGPoint {
        guard want.x.isFinite, want.y.isFinite else { return topCentre(main) }
        let point = CGPoint(x: want.x + width / 2, y: want.y + height - 20)
        func distance(_ r: CGRect) -> CGFloat {
            let dx = max(r.minX - point.x, 0, point.x - r.maxX), dy = max(r.minY - point.y, 0, point.y - r.maxY)
            return dx * dx + dy * dy
        }
        let visible = screens.min { distance($0.frame) < distance($1.frame) }?.visible ?? main
        return clampTo(want, visible: visible)
    }

    /// Where the panel goes: where the person dragged it, kept on the screen it is over (Orb.clampTo), when that spot is
    /// still on a screen; else the top centre of the main screen. `screens`: each screen's whole frame and the part that
    /// is visible.
    public static func origin(saved: CGPoint?, screens: [(frame: CGRect, visible: CGRect)], main: CGRect) -> CGPoint {
        guard let saved, saved.x.isFinite, saved.y.isFinite else { return topCentre(main) }
        let centre = CGPoint(x: saved.x + width / 2, y: saved.y + height / 2)
        guard let screen = screens.first(where: { $0.frame.contains(centre) }) else { return topCentre(main) }
        return clampTo(saved, visible: screen.visible)
    }
}
