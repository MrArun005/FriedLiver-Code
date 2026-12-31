import AppKit
import CompanionCore

/// Talking to FriedLiver through the character: hold the shortcut (or click the mic) and say what to do.
/// The words are recognized on this Mac and stream to the FriedLiver window most recently in front as they
/// come; the editor starts the agent once the first clause is clear and passes the rest to the same request,
/// so the work begins while you are still talking. "Stop" stops it. The audio is never kept.
final class VoiceController {
    enum Mode { case hold, toggle }

    weak var character: CharacterWindowController?
    /// A line in the character's bubble, for when the panel is not up.
    var say: (String) -> Void = { _ in }

    private let listener = VoiceListener()
    /// The connection to the editor; taking notes uses it too, so the editor's answers come back on one line.
    let link = VoiceLinkClient()
    private let chat = CodexChat()
    private var direct = false
    private var chatSpeech = [String]()
    private var readingChat = false

    private func readNextChat() {
        guard !readingChat, !chatSpeech.isEmpty else { return }
        guard Self.speaksReplies, !isListening || (followUp && !heardAny) else {
            chatSpeech.removeAll()
            return
        }
        readingChat = true
        speak(.said(agent: "Maya", text: chatSpeech.removeFirst()))
    }

    private func clearChatSpeech() {
        chatSpeech.removeAll()
        if readingChat { speaker.stop() }
        readingChat = false
    }
    static var projectTasks: Bool { UserDefaults.standard.bool(forKey: "projectTasks") }
    static var routeTests: Bool { UserDefaults.standard.bool(forKey: "routeTests") }

    private struct TestRules: Decodable {
        let prefix, run, repair, fixOnly, suffix, instructions, readOnly, fix, stop: String
        let projects: [String: String]
        func project(_ text: String) -> (action: String, target: String)? {
            guard text.utf16.count <= 300, text.rangeOfCharacter(from: .newlines) == nil else { return nil }
            let line = text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "’", with: "'")
                .replacingOccurrences(of: " +", with: " ", options: .regularExpression)
            for (action, body) in projects {
                guard let regex = try? NSRegularExpression(pattern: prefix + "(?:" + body + ")" + suffix, options: .caseInsensitive),
                      let match = regex.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)) else { continue }
                if match.numberOfRanges > 1, let range = Range(match.range(at: 1), in: line) {
                    return (action, String(line[range]))
                }
                return (action, "")
            }
            return nil
        }
        func request(_ text: String) -> String? {
            guard text.utf16.count <= 300, text.rangeOfCharacter(from: .newlines) == nil else { return nil }
            let line = text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "’", with: "'")
                .replacingOccurrences(of: " +", with: " ", options: .regularExpression)
            func matches(_ body: String) -> Bool {
                line.range(of: prefix + "(?:" + body + ")" + suffix, options: [.regularExpression, .caseInsensitive]) != nil
            }
            let fixing = matches(run + repair + "|" + fixOnly)
            guard fixing || matches(run) else { return nil }
            return [line, instructions, fixing ? fix : readOnly].joined(separator: " ")
        }
    }

    private static let testRules: TestRules? = {
        guard let url = Bundle.main.url(forResource: "test-tasks", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(TestRules.self, from: data)
    }()

    static var assistantEnabled: Bool { UserDefaults.standard.bool(forKey: "mayaAssistant") }
    static var chatEnabled: Bool { UserDefaults.standard.bool(forKey: "codexChat") }

    @discardableResult
    func stopChat() -> Bool {
        let active = chat.busy || readingChat
        clearChatSpeech()
        chat.stop()
        if active { replied(.stopped) }
        return active
    }

    private func askChat(_ text: String) -> Bool {
        if chat.busy || running { say("Please wait for the current request or stop it first."); return false }
        clearChatSpeech()
        chat.event = { [weak self] kind, line, speech in
            guard let self else { return }
            if !speech.isEmpty && Self.speaksReplies {
                self.chatSpeech.append(speech)
                self.readNextChat()
            }
            switch kind {
            case "delta": self.panel.setStatus(line)
            case "said":
                self.replied(.done)
                self.replied(.said(agent: "Codex", text: line), silent: true)
            default: self.clearChatSpeech(); self.replied(.error(line))
            }
        }
        guard chat.ask(text) else { return false }
        panel.setTranscript(text)
        replied(.started(agent: "Codex", text: text), silent: true)
        return true
    }
    /// An answer about notes: true when the notes took it.
    var onNotesReply: (VoiceReply) -> Bool = { _ in false }
    /// "Take notes", "stop taking notes", "notes so far", said into the mic.
    var onNotesCommand: (NotesCommand) -> Void = { _ in }
    /// Why the mic can't be used now (notes have it), or nil.
    var busy: () -> String? = { nil }
    /// The names the wake word answers to (its own, the editor's named agents), for whisper.
    var wakeNames: () -> [String] = { [] }
    /// Listening ended (sent, dropped or failed): the wake word listens again, when it is on.
    var onIdle: () -> Void = {}
    /// What it did, by fixed name ("voice: listening"), for Send Feedback (never the words).
    var recent: (String) -> Void = { _ in }
    /// Only Maya (the orb at the top, no character): the panel over the character never shows; what it would say goes
    /// to `say`, which the orb's chip shows, and the words heard show there too (heardWords).
    var panelHidden: () -> Bool = { false }
    /// ⌃⌥T to typing while the panel is hidden: what was heard and not sent goes to the orb's type box instead.
    var typeInstead: (String) -> Void = { _ in }
    /// A reply from the editor (not one about notes), and whether the orb showed a request working before it: the orb's
    /// "Done" (Orb.ackAfter).
    var onReplied: (VoiceReply, Bool) -> Void = { _, _ in }
    /// That reply's answer says that something was not done, or asks.
    var leftUndone: Bool { link.extra.undone }
    /// When the orb last stopped everything (stopAll): for Orb.quietSeconds after it nothing listens again by itself.
    private var stoppedAt: Date?
    /// Whether the request runs in the editor (started or sent, until stopped, done or an error).
    private(set) var running = false
    /// Whether the orb shows a request voice started as working: as `running`, but it ends once its answer is said, so
    /// the orb's "Done" shows then rather than a reply later (Orb.workingAfter).
    private(set) var working = false
    /// What the editor took of this utterance (its started/sent replies): switching to typing keeps only the rest.
    private var sent: [String] = []
    /// The words heard so far in this utterance, with any typed draft before them.
    private var words = ""
    /// Words heard with the wake word in the same breath ("Hey Thor, open…"), put before what is heard next.
    private var prefix = ""
    /// The named agent the wake word heard ("Hey Pilot"): every line of this utterance is for it.
    private var to: String?
    private let panel = VoicePanelController()
    private var ids = UtteranceIDs()
    private var utterance: String?
    private var seq = 0
    private var mode = Mode.toggle
    private var pressedAt = Date.distantPast
    private var startedAt = Date.distantPast
    private var lastWords = Date.distantPast
    private var heardAny = false
    /// Words came with the wake word (prefix): when it last heard a voice (startFromWake), until this listener hears words.
    private var wakeVoiceAt: Date?
    private var watch: Timer?
    private var hideLater: DispatchWorkItem?
    /// A conversation (Talk): it listens again, with no name, until this (renewed by every word sent).
    private var talkUntil = Date.distantPast
    private var talking: Bool { talkUntil > Date() }
    /// The app in front when the person spoke, by the name macOS shows for it (never the Companion itself): sent with
    /// the final words as `front`, so the editor runs its instant commands ("scroll down", "next tab", "zoom in") there.
    private var front: String?
    /// Whether this utterance's words go to the editor. A follow-up's (no name) only once they read as a request to her
    /// (FollowUp.judge); until then even its partials are held, since the editor acts on a partial that holds still.
    private var accepted = true
    /// The last answer said was a question ("Which file?"): the next words heard without the name are its answer.
    private var lastReplyAsked = false
    /// This follow-up comes right after such a question.
    private var asked = false
    /// Listening again after dropped words (followUpDropped): the conversation's window is not started again.
    private var keepWindow = false

    /// How long it keeps listening after the last words (Wake Word › Keep Listening), 0 for off.
    static var talkSeconds: Int {
        Talk.seconds(saved: UserDefaults.standard.object(forKey: "talkSeconds") as? Int, keepListening: keepsListening)
    }

    /// The app in front now, or nil when it is the Companion itself or its name is not one the editor takes
    /// (VoiceWire.frontApp). The voice panel never takes the front (VoicePanel: a non-activating panel).
    private static func appInFront() -> String? {
        guard let app = NSWorkspace.shared.frontmostApplication,
              app.processIdentifier != NSRunningApplication.current.processIdentifier
        else { return nil }
        return VoiceWire.frontApp(app.localizedName)
    }

    private func extendTalk() {
        let seconds = VoiceController.talkSeconds
        talkUntil = seconds > 0 ? Date().addingTimeInterval(TimeInterval(seconds)) : .distantPast
    }

    /// A request went: listen again, without the name, while the conversation lasts (not while it speaks).
    private func listenOnInTalk() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in
            guard let self, self.talking, !self.isListening, !self.speaker.isSpeaking, self.busy() == nil else { return }
            self.onSpokeReply()
        }
    }

    var isListening: Bool { utterance != nil }
    /// The words heard so far in this utterance while it listens (the orb's chip shows them); empty otherwise.
    var heardWords: String { isListening ? words : "" }
    /// An answer is being said aloud now.
    var isSpeaking: Bool { speaker.isSpeaking }
    /// The voice's loudness now, 0 to 1, while it listens (the orb swells with it).
    private(set) var level: Float = 0

    // MARK: - "Stop" and "wait" without her name (ControlListener; the same rules as companion-cross/src/main.js)

    let ears = ControlListener()
    /// Muted: no microphone of hers is open (AppDelegate.toggleWakeMute).
    var muted: () -> Bool = { false }
    static var stopByVoice: Bool { UserDefaults.standard.object(forKey: "stopByVoice") as? Bool ?? true }
    /// Work waits for the person's "go on", or for what a voice turns out to say (HeldWork).
    private var work = HeldWork()
    var held: Bool { work.held }
    private var editorHolds = false
    /// A "stop" went to FriedLiver though nothing was known to run.
    private var quietStop = false
    /// How long the editor has to answer "wait" or "go on" before she says that she cannot tell.
    static let heldSeconds: TimeInterval = 2
    private var heldCheck: Timer?
    /// The last request left at this time and the editor has not answered it yet: a stop must reach it too.
    private var sentAt = Date.distantPast
    private var hushed = false
    /// "Go on" with no name counts this long after the "wait": later, it may be a television that says "Continue".
    static let goSeconds: TimeInterval = 30
    private var earsWatch: Timer?

    /// Something voice started runs, waits, or is on its way: what "stop" is for.
    private var taskRuns: Bool {
        if link.isStarting { return Date().timeIntervalSince(sentAt) < 40 }
        return link.isOpen && (held || running || Date().timeIntervalSince(sentAt) < 15)
    }

    private func setUpEars() {
        ears.onEvent = { [weak self] in self?.eared($0) }
        speaker.onBegin = { [weak self] in self?.ears.sheBegins() }
        speaker.onPiece = { [weak self] text, samples, rate in self?.ears.sheSays(text, samples: samples, rate: rate) }
        speaker.onSilenced = { [weak self] in
            self?.hushed = false
            self?.ears.sheStops()
        }
        ears.prepare { [weak self] why in if why != nil { self?.recent("stop words: small recognizer missing") } }
        earsWatch = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.updateEars() }
    }

    /// The microphone for these words is open only while she speaks or a task runs; muted, never.
    func updateEars() {
        let speaking = speaker.isSpeaking
        let wanted = VoiceController.stopByVoice && !muted() && busy() == nil && (speaking || taskRuns)
        // A request of the person's own is heard by its listener, which takes these words too (heard).
        ears.setHeardElsewhere(isListening && !speaking && !(followUp && taskRuns))
        if wanted { ears.open() } else if ears.isOpen {
            ears.close()
            if hushed { goOnSpeaking() }
        }
        // Whatever became of what was being heard: a hold the person did not ask for is not kept without a word.
        if let since = work.probing, Date().timeIntervalSince(since) > 6, !hushed, !isListening { askWait() }
    }

    private func eared(_ event: ControlListener.Event) {
        switch event {
        case .control(let c): controlSaid(c.means, heard: c.heard, byEars: true)
        case .pause(let over):
            if over {
                hushed = true
                speaker.hold(true)
            }
            probe()
        case .resume(let over):
            if over { goOnSpeaking() }
            probed()
        case .unsure: askWait()
        case .words(let text): spokenOver(text)
        case .failed(let why): recent("stop words: \(why)")
        }
    }

    private func goOnSpeaking() {
        guard hushed else { return }
        hushed = false
        speaker.hold(false)
    }

    /// Somebody may be saying "stop" or "wait": FriedLiver begins no further step until that is known. Nothing is said of it.
    private func probe() {
        guard editorHolds, taskRuns, work.probe() else { return }
        link.send(VoiceWire.hold(quiet: true))
    }

    /// It was nothing of the kind: the work goes on.
    private func probed() {
        if work.probed() { link.send(VoiceWire.go(quiet: true)) }
    }

    // MARK: - FriedLiver behind her (CompanionCore's Behind; docs/VOICE.md, "Only Maya")

    static var keepsBehind: Bool { UserDefaults.standard.object(forKey: "behind") as? Bool ?? true }
    private var behind = Behind()
    private var recovered = false
    /// A start nobody asked for in words: who waits for it instead of the panel.
    private var behindStarted: ((Bool) -> Void)?

    /// Starts FriedLiver hidden, unless it runs; nothing is said of it. Not before the setup is done.
    func startBehind(_ done: @escaping (Bool) -> Void = { _ in }) {
        guard VoiceController.keepsBehind, UserDefaults.standard.bool(forKey: "setupDone"), !link.isStarting else { return done(false) }
        if link.connect() { return done(true) }
        behindStarted = done
        if !link.startEditor(behind: true) {
            behindStarted = nil
            done(false)
        }
    }

    /// The connection went a moment ago. Ended without having been closed: started again, and what was under way is said.
    private func gone(_ was: VoiceLinkInfo, held: String?) {
        guard VoiceController.keepsBehind, let next = behind.ended(VoiceLinkClient.how(was)) else {
            if let held { tell(held) }
            return
        }
        guard next.restart else { return tell(Behind.line(restarted: nil, was: next.was)) }
        startBehind { [weak self] ok in
            // Its hello is on the way: whether it wrote down what was done, and says that itself.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                guard let self else { return }
                let itself = ok && self.recovered
                let line = Behind.line(restarted: ok, was: itself ? "" : next.was)
                if ok, itself || next.was.isEmpty { self.say(line) } else { self.tell(line) }
            }
        }
    }

    /// Nobody can tell what was said: the work stays held, and the person is asked.
    private func askWait() {
        if work.probing != nil { waitAsked(says: "I heard you and I’m waiting. Say “go on”, or “stop”.") }
    }

    /// The work is held for the person from here on: only they end it.
    private func waitAsked(says: String? = nil) {
        guard link.isOpen else {
            work.end()
            return tell("I can’t reach FriedLiver to let it wait: say “stop”, or look at its window.")
        }
        work.wait(says: says)
        link.send(VoiceWire.hold())
        watchHeld()
    }

    /// The editor answers a "wait" or a "go on" at once; when it does not, nothing is claimed that is not known.
    private func watchHeld() {
        heldCheck?.invalidate()
        heldCheck = Timer.scheduledTimer(withTimeInterval: VoiceController.heldSeconds, repeats: false) { [weak self] _ in
            guard let self, let text = self.work.silence() else { return }
            self.tell(text)
        }
    }

    private func tell(_ text: String) {
        say(text)
        if VoiceController.speaksReplies { speaker.speak(text, mayAsk: false) }
    }

    /// Other words over her: she stays silent. They are a request only when said to her by name.
    private func spokenOver(_ text: String) {
        recent("voice: spoken over")
        speaker.stop()
        let verdict = FollowUp.judge(text, confidence: nil, named: false, names: wakeNames(), bare: true, asked: false)
        if verdict.send, ControlWords.named(text), !isListening, link.connect() {
            work.end() // the editor lets go of its hold with the new words
            sentAt = Date()
            return link.send(VoiceWire.ended(utterance: ids.make(), seq: 0, text: Wake.matchAny(text, names: wakeNames(), bare: true)?.rest ?? text, front: VoiceController.appInFront()))
        }
        if !text.isEmpty { say("Not sent: “\(ClipboardHistory.label(for: text, max: 40))”") }
        askWait()
    }

    /// "Stop", "wait" or "go on" was said while she spoke or a task ran. It only ever ends, holds or lets go.
    private func controlSaid(_ means: ControlWords.Means, heard: String, byEars: Bool) {
        let speaking = speaker.isSpeaking, runs = taskRuns
        guard means == .go ? held : speaking || runs else { return }
        if means == .go, byEars, Date().timeIntervalSince(work.waitedAt) > VoiceController.goSeconds, !ControlWords.named(heard) {
            return say("Still waiting: say “Maya, go on”, or “stop”.")
        }
        recent("voice: \(means.rawValue)")
        speaker.stop()
        if isListening, !byEars || speaking { dropListening() }
        switch means {
        case .go:
            guard link.isOpen else {
                work.end()
                return tell(HeldWork.lost)
            }
            work.go()
            link.send(VoiceWire.go())
            watchHeld()
        case .wait where runs:
            // Said again: what was asked since the last one waits too.
            if editorHolds { waitAsked() } else { say("This FriedLiver can’t wait in the middle: say “stop” to stop it.") }
        case .stop where runs:
            work.end()
            quietStop = false
            sentAt = .distantPast
            link.dropHeld()
            running = false
            working = false
            if link.connect() { link.send(VoiceWire.stop()) }
        case .stop:
            // Nothing is known to run: she is only silent. FriedLiver hears it all the same, in case that is wrong; its
            // "stopped" is told only when something did run (earsHeard).
            if link.isOpen {
                quietStop = true
                link.send(VoiceWire.stop())
            }
            listenOnInTalk()
        default: listenOnInTalk()
        }
    }

    /// What was being heard was only one of these words: it ends, and nothing of it is sent.
    private func dropListening() {
        guard let id = utterance else { return }
        listener.cancel()
        link.send(VoiceWire.cancel(utterance: id))
        stopListening()
        panel.hide()
    }

    /// The microphone is muted: what is being heard is dropped, and the ears close, at once.
    func mute() {
        dropListening()
        talkUntil = .distantPast
        updateEars()
    }

    /// What a reply changes for the ears; false: it is told to nobody (a hold nobody asked for in words, or its end).
    private func earsHeard(_ reply: VoiceReply) -> Bool {
        let extra = link.extra
        switch reply {
        case .ready:
            editorHolds = extra.holds
            work.connected(held: extra.held)
            recovered = extra.recovered
            if extra.working { running = true }
        case .started, .sent: sentAt = .distantPast
        case .stopped, .done, .error:
            sentAt = .distantPast
            if reply == .stopped, quietStop {
                quietStop = false
                if !extra.telling, !extra.working { return false }
            }
            if !extra.working { work.end() }
        case .held(let on, _, let nothing, _):
            switch work.answered(on: on, nothing: nothing, quiet: extra.quiet) {
            case .nothing: return false
            case .says(let text):
                tell(text)
                return false
            case .asItIs: return true
            }
        default: break
        }
        return true
    }

    init() {
        listener.onPartial = { [weak self] text in self?.heard(text, final: false) }
        listener.onFinal = { [weak self] text, named in self?.heard(text, final: true, named: named) }
        listener.onLevel = { [weak self] level in
            self?.level = level
            self?.panel.setLevel(level)
            self?.character?.setVoiceLevel(level)
        }
        listener.onProblem = { [weak self] problem in self?.problem(problem.line) }
        link.onReply = { [weak self] reply in
            guard let self, !self.onNotesReply(reply) else { return }
            switch reply {
            case .started(let agent, _) where agent == "Maya Project" || agent == "Maya Assistant": self.link.projectPinned = true
            case .done, .stopped, .error: self.link.projectPinned = false
            default: break
            }
            self.replied(reply)
        }
        link.onStarted = { [weak self] ok in
            guard let self else { return }
            if let told = self.behindStarted {
                self.behindStarted = nil
                told(ok)
                if ok || !(self.isListening || self.panel.isVisible) { return }
            }
            if !ok { return self.problem("FriedLiver did not start: open it, then try again.") }
            if self.panel.isVisible { self.panel.setStatus(self.talkingTo) }
        }
        link.onBroken = { [weak self] was in
            guard let self else { return }
            let text = self.work.broke()
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.gone(was, held: text) }
        }
        setUpEars()
        panel.onClose = { [weak self] in self?.close() }
        panel.onType = { [weak self] text in
            self?.type(text) { [weak self] ok in
                // Not sent: the words come back to the field for another try, unless something else was typed there since.
                guard let self, !ok, self.panel.isVisible, self.panel.draft.isEmpty else { return }
                self.panel.setDraft(text, focus: false)
            }
        }
    }

    // MARK: - Starting and stopping

    /// The mic button: start listening, or, while listening, send what was said.
    func toggle() {
        if isListening { finish() } else { start(.toggle) }
    }

    /// The shortcut went down: listen while it is held.
    func press() {
        guard !isListening else { return } // the key repeats while held
        start(.hold)
    }

    /// The shortcut came up. A quick tap keeps listening hands-free, as a click on the mic does.
    func release() {
        guard isListening, mode == .hold else { return }
        if Date().timeIntervalSince(pressedAt) < 0.35 {
            mode = .toggle
            listener.earlyFinal = true
            lastWords = Date()
            return
        }
        finish()
    }

    /// "Hey <name>" was heard (WakeListener): listen as a click on the mic does, the words after it first. `voiceAt`: when
    /// the wake word last heard a voice; with words after the name, the quiet since then counts, so "Hey Maya, open Notes"
    /// said in one breath goes once that quiet is long enough (watchSilence), not after the 8 s that waits for a first word.
    func startFromWake(_ heard: String, to: String? = nil, voiceAt: Date? = nil) {
        guard !isListening else { return }
        start(.toggle)
        self.to = isListening ? to : nil
        prefix = isListening ? heard : ""
        if !prefix.isEmpty { panel.setTranscript(prefix) }
        wakeVoiceAt = isListening && !prefix.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? voiceAt : nil
    }

    func start(_ mode: Mode) {
        // Taken first, before anything of the Companion's shows.
        let inFront = VoiceController.appInFront()
        hideLater?.cancel()
        clearChatSpeech()
        speaker.stop() // you talk: it stops talking
        prefix = ""
        wakeVoiceAt = nil
        to = nil
        followUp = false
        if let why = busy() { return say(why) }
        // No FriedLiver window listens: start it hidden; what is said meanwhile goes once it listens.
        direct = Self.assistantEnabled || Self.chatEnabled
        if direct && (Self.assistantEnabled || Self.routeTests || Self.projectTasks) { _ = link.connect() }
        guard direct || link.connect() || link.startEditor(behind: VoiceController.keepsBehind) else { return problem("Install FriedLiver first: I pass what you say to its agents.") }
        self.mode = mode
        sent = []
        words = ""
        recent("voice: listening")
        pressedAt = Date()
        startedAt = Date()
        lastWords = Date()
        heardAny = false
        front = inFront
        accepted = true
        asked = false
        utterance = ids.make()
        seq = 0
        if !keepWindow { extendTalk() }
        character?.setListening(true)
        panel.setTranscript("")
        panel.setStatus(talkingTo)
        panel.setListening(true)
        showPanel()
        VoiceListener.authorize { [weak self] problem in
            guard let self, self.utterance != nil else { return }
            if let problem { return self.problem(problem.line) }
            // Wake Word › Accurate Speech, once its model is here: whisper.cpp gives the final words.
            self.listener.whisper = UserDefaults.standard.bool(forKey: "accurateSpeech") && WhisperRunner.shared.isReady ? WhisperRunner.shared : nil
            self.listener.names = self.wakeNames()
            // Hands-free, whisper's words at a pause may be the final (VoiceListener.paused); held, letting go sends.
            self.listener.earlyFinal = self.mode == .toggle
            self.listener.start()
            if self.listener.isListening { self.watchSilence() }
        }
    }

    private var talkingTo: String {
        if direct { return Self.assistantEnabled ? "Talking to Maya Assistant" : "Talking to ChatGPT" }
        if link.isStarting { return "Starting FriedLiver…" }
        return link.workspace.map { $0.isEmpty ? "Talking to FriedLiver" : "Talking to FriedLiver · \($0)" } ?? ""
    }

    /// That's all: what was heard goes as the end of this utterance.
    func finish() {
        guard isListening else { return }
        if listener.isListening { listener.finish() } else { stopListening() }
    }

    /// Dropped: what was not sent yet is not sent, and the panel goes.
    func close() {
        clearChatSpeech()
        speaker.stop()
        if let id = utterance {
            listener.cancel()
            link.send(VoiceWire.cancel(utterance: id))
        }
        stopListening()
        panel.hide()
    }

    /// The panel follows the character when it moves.
    func follow() {
        guard panel.isVisible, let place = character?.whereItShows else { return }
        panel.follow(over: place.frame, on: place.screen)
    }

    // MARK: - Words

    /// `named`: whisper took the name off the front of these final words (VoiceListener.onFinal).
    private func heard(_ heardText: String, final: Bool, named: Bool = false) {
        guard let id = utterance else { return }
        let text = prefix.isEmpty ? heardText : heardText.isEmpty ? prefix : "\(prefix) \(heardText)"
        // "Stop", "wait", "go on" on their own while something runs: as the ears take them (not "Hey Pilot, stop").
        if final, to == nil, let means = ControlWords.means(text, only: true), means == .go ? held : speaker.isSpeaking || taskRuns {
            dropListening()
            return controlSaid(means, heard: named ? "Maya, \(text)" : text, byEars: false)
        }
        // The Companion's own commands are never sent as a request (the editor holds them back while they may be one).
        // "That's all", "thanks, bye": done talking; the name wakes it again.
        if final, Talk.ends(text) {
            link.send(VoiceWire.cancel(utterance: id))
            talkUntil = .distantPast
            stopListening()
            panel.hide()
            say("Okay. Say my name when you need me.")
            return
        }
        if final, let command = NotesCommand(text) {
            link.send(VoiceWire.cancel(utterance: id))
            stopListening()
            panel.hide()
            onNotesCommand(command)
            return
        }
        words = text
        panel.setTranscript(text)
        if !text.isEmpty, !final {
            // A follow-up listens long before anyone speaks: the app in front is taken again at its first words.
            if !heardAny, followUp { front = VoiceController.appInFront() }
            heardAny = true
            lastWords = Date()
        }
        // After an answer, without the name: held here until the words read as a request to her (FollowUp.judge); only
        // then do they go and keep the conversation on. Words that never do are dropped (followUpDropped).
        if !accepted, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let verdict = followUpVerdict(text, named: named)
            if !verdict.send, final { return followUpDropped(verdict.why, heard: text) }
            accepted = verdict.send
            if accepted, final { extendTalk() } // its partials were held, so they did not keep the conversation on
        }
        if !final {
            guard accepted else { return } // held: not sent, and it does not keep the conversation on
            if !text.isEmpty { extendTalk() }
        }
        if !direct { link.send(final ? VoiceWire.ended(utterance: id, seq: seq, text: text, to: to, front: front) : VoiceWire.partial(utterance: id, seq: seq, text: text, to: to)) }
        seq += 1
        if final {
            if !text.isEmpty { sentAt = Date() }
            let wasFollowUp = followUp
            stopListening()
            if direct && (Self.assistantEnabled || Self.chatEnabled) && !text.isEmpty {
                type(text, foreground: front) { [weak self] sent in
                    if !sent { self?.panel.setDraft(text, focus: false) }
                }
            }
            if text.isEmpty, wasFollowUp {
                talkUntil = .distantPast // nothing more: the conversation is over
                return panel.hide()
            }
            if text.isEmpty {
                if panel.isVisible { panel.setStatus("I didn't catch that") } else { say("I didn't catch that") }
            } else {
                listenOnInTalk()
            }
            hideSoon()
        }
    }

    // MARK: - One session, by voice or typing

    /// The session shortcut (⌃⌥F): start listening; while it listens, that's all (send it); while the request runs, stop
    /// it, as Skydive's same shortcut does.
    func session() {
        let action = VoiceSession.action(listening: isListening, running: running)
        switch action {
        case .start:
            recent("session: start")
            let draft = panel.draft
            start(.toggle)
            if isListening, !draft.isEmpty {
                prefix = draft
                panel.setDraft("", focus: false)
                panel.setTranscript(draft)
            }
        case .finish:
            recent("session: finish")
            finish()
        case .stop:
            recent("session: stop")
            if stopChat() { speaker.stop(); return }
            speaker.stop()
            guard link.connect() else { return problem("Open FriedLiver first: I pass what you say to its agents.") }
            link.send(VoiceWire.stop())
            panel.setStatus("Stopping…")
            showPanel()
        }
    }

    /// The orb's stop square and ×: she stops talking and listening at once (what was not sent is not sent), every
    /// request voice started stops (the editor's own stop, as the session shortcut sends it), and for Orb.quietSeconds
    /// nothing listens again by itself. What was said or typed while FriedLiver starts is dropped, so it never starts a
    /// request after the stop. Nothing is approved or undone by it.
    func stopAll() {
        stopChat()
        stoppedAt = Date()
        recent("orb: stop")
        speaker.stop()
        work.end()
        sentAt = .distantPast
        if isListening { close() }
        link.dropHeld() // after close(): its cancel is held too while FriedLiver starts
        talkUntil = .distantPast
        running = false
        working = false
        guard link.connect() else { return } // FriedLiver not open: nothing of it runs to stop
        link.send(VoiceWire.stop())
    }

    /// Only Maya turned on: the panel goes; off, it shows again with the next request.
    func panelHiddenChanged() {
        if panelHidden() { panel.hide() }
    }

    /// The switch shortcut (⌃⌥T): from listening to typing, with what was heard and not sent yet in the field; from
    /// typing back to listening, with the typed draft as the start of what is said. One session, nothing sent twice.
    func switchMode() {
        if isListening, let id = utterance {
            let draft = VoiceSession.draft(heard: words, sent: sent)
            listener.cancel()
            link.send(VoiceWire.cancel(utterance: id))
            stopListening()
            recent("switch: typing")
            hideLater?.cancel()
            if panelHidden() { return typeInstead(draft) }
            panel.setTranscript("")
            panel.setStatus("Typing — ⌃⌥T to talk again")
            showPanel()
            panel.setDraft(draft, focus: true)
            return
        }
        recent("switch: voice")
        let draft = panel.draft
        start(.toggle)
        guard isListening else { return }
        panel.setDraft("", focus: false)
        if !draft.isEmpty {
            prefix = draft
            words = draft
            panel.setTranscript(draft)
        }
    }

    /// Typed into the panel (or the orb's type box): the same request gets it, as spoken words would. `done`: true once
    /// the line is written to FriedLiver (after it starts, when it was not open); false when it was not, and it says so
    /// ("Not sent…"), unless a stop dropped it on purpose. Whoever typed it keeps the words until then.
    func type(_ text: String, foreground: String? = nil, done: @escaping (Bool) -> Void = { _ in }) {
        if (Self.assistantEnabled || (Self.chatEnabled && (Self.routeTests || link.projectPinned))) && running && !chat.busy, let rules = Self.testRules,
           text.trimmingCharacters(in: .whitespacesAndNewlines).range(of: rules.stop, options: [.regularExpression, .caseInsensitive]) != nil {
            speaker.stop()
            link.send(VoiceWire.stop())
            return done(true)
        }
        let task = !Self.assistantEnabled && Self.chatEnabled && Self.routeTests ? Self.testRules?.request(text) : nil
        let project = Self.assistantEnabled || (Self.chatEnabled && Self.projectTasks) ? Self.testRules?.project(text) : nil
        if !Self.assistantEnabled && Self.chatEnabled && task == nil && project == nil { return done(askChat(text)) }
        if task != nil || project != nil {
            let control = project?.action == "status" || project?.action == "stop"
            guard !running || control, !chat.busy else {
                say("Please wait for the current request or stop it first.")
                return done(false)
            }
            guard link.connect(target: project?.target ?? ""), let workspace = link.workspace, !workspace.isEmpty else {
                say("Open the project in FriedLiver first.")
                return done(false)
            }
        }
        guard project != nil || task != nil || link.connect() || link.startEditor(behind: VoiceController.keepsBehind) else {
            problem("Not sent: install FriedLiver first. I pass what you type to its agents.")
            return done(false)
        }
        recent("voice: typed")
        panel.setTranscript(text)
        panel.setStatus("Sending…")
        hideSoon(after: 20)
        let at = Date()
        let line: String
        if let project {
            line = VoiceWire.project(action: project.action, target: project.target)
        } else if Self.assistantEnabled {
            line = VoiceWire.assistant(text, front: foreground ?? Self.appInFront())
        } else {
            line = VoiceWire.typed(task ?? text)
        }
        link.send(line) { [weak self] ok in
            if !ok, let self {
                self.recent("voice: not sent")
                // Dropped by a stop since: as asked, nothing to say.
                if (self.stoppedAt ?? .distantPast) < at {
                    if self.panel.isVisible { self.panel.setStatus(VoiceSession.notSent) } else { self.say(VoiceSession.notSent) }
                }
            }
            done(ok)
        }
    }

    /// Speak Replies (Wake Word menu; on unless turned off): the answer said aloud, never while the mic listens.
    static var speaksReplies: Bool { UserDefaults.standard.object(forKey: "speakReplies") as? Bool ?? true }
    /// The one voice that speaks: the editor's answers here, and Apple Intelligence's replies (AppDelegate).
    let speaker = VoiceSpeaker()
    /// Keep Listening (Wake Word menu; on unless turned off): a conversation (Talk, talkSeconds): after a request goes and
    /// after each answer is said, it listens for more without the name (the owner, 2026-12-18: "always ready to listen, just asking a
    /// name to start, then it'll keep listening"). Silence ends it quietly and the wake word listens again. What is heard
    /// there goes only when it reads as a request to her (FollowUp.judge, heard).
    static var keepsListening: Bool { UserDefaults.standard.object(forKey: "keepListening") as? Bool ?? true }
    /// It finished saying an answer: the app frees the mic from the wake word, then calls listenAfterReply().
    var onSpokeReply: () -> Void = {}
    /// This listening is a follow-up after an answer: quiet means "nothing more", not "I didn't catch that".
    private var followUp = false

    private func spoke() {
        if readingChat {
            readingChat = false
            if !chatSpeech.isEmpty { return readNextChat() }
        }
        if chat.busy { return }
        guard VoiceController.talkSeconds > 0, !isListening, !speaker.isSpeaking, busy() == nil else { return }
        onSpokeReply()
    }

    /// Listens for more, without the name; the quiet chosen under Keep Listening, or "that's all", ends it. Not just after
    /// a stop from the orb (Orb.quiet): the conversation is over.
    func listenAfterReply() {
        guard !isListening, !Orb.quiet(stoppedAt: stoppedAt, now: Date()) else { return }
        start(.toggle)
        followUp = isListening
        // Without the name: its words go once they read as a request (FollowUp.judge); after a question, as the answer.
        accepted = !followUp
        asked = followUp && lastReplyAsked
        if followUp { panel.setStatus("Listening… say “that's all” when you're done") }
    }

    /// Whether words heard in a follow-up (no name) go to the editor: FollowUp.judge, with what the Mac's listener gives
    /// of them. No confidence: VoiceListener reads only Speech's words, and whisper.cpp's text output carries none.
    private func followUpVerdict(_ text: String, named: Bool) -> FollowUp.Verdict {
        FollowUp.judge(text, confidence: nil, named: named, names: wakeNames(), bare: true, asked: asked)
    }

    /// Words heard after an answer without the name that do not read as a request to her (FollowUp.judge): talk in the
    /// room. Nothing of it reached the editor (its partials were held). It listens on for the rest of the window it
    /// already had, not longer: dropped words never extend it, so a talking room cannot keep the microphone open; when
    /// that time is up, it ends quietly as a follow-up that hears nothing does. While it speaks it does not listen again
    /// here: the end of the answer (spoke) does.
    private func followUpDropped(_ why: String, heard: String) {
        if let id = utterance { link.send(VoiceWire.cancel(utterance: id)) }
        recent("voice: not a request, dropped (\(why))")
        stopListening()
        guard talking else {
            talkUntil = .distantPast
            return panel.hide()
        }
        let shown = ClipboardHistory.label(for: heard, max: 40)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            guard let self else { return }
            guard self.talking, !self.isListening, !self.speaker.isSpeaking, VoiceController.talkSeconds > 0, self.busy() == nil else {
                if !self.isListening { self.panel.hide() }
                return
            }
            // As after an answer: the app frees the mic from the wake word, then listenAfterReply, with the same window.
            self.keepWindow = true
            self.onSpokeReply()
            self.keepWindow = false
            guard self.isListening else { return self.panel.hide() }
            // The panel says what was not sent and that it still listens, so a dropped follow-up is never a silent mystery.
            if self.followUp, !self.heardAny { self.panel.setStatus("Not sent: “\(shown)” didn't sound like a request. Still listening…") }
        }
    }

    private func speak(_ reply: VoiceReply) {
        // What was already done comes next, as an answer.
        if reply == .stopped, link.extra.telling { return }
        guard VoiceController.speaksReplies, let words = VoiceWire.spoken(reply) else { return }
        if isListening {
            // Listening for more in a conversation, nothing said yet: the mic pauses for the answer, then listens
            // again once it is said (spoke). While the person is talking, the answer is only shown: never over them.
            guard followUp, !heardAny, let id = utterance else { return }
            listener.cancel()
            link.send(VoiceWire.cancel(utterance: id))
            stopListening()
        }
        let spoken: String
        if case .started = reply, speaker.choice == .maya {
            spoken = "On it."
        } else {
            spoken = words
        }
        speaker.speak(spoken, mayAsk: false) { [weak self] in self?.spoke() }
    }

    private func replied(_ reply: VoiceReply, silent: Bool = false) {
        behind.heard(reply, working: link.extra.working)
        guard earsHeard(reply) else { return }
        // An answer that asks something ("Which file?"): the next words heard without the name are its answer.
        if VoiceWire.spoken(reply) != nil {
            if case .said(_, let text) = reply { lastReplyAsked = FollowUp.asks(text) } else { lastReplyAsked = false }
        }
        if !silent { speak(reply) }
        running = VoiceSession.running(running, after: reply) || (link.extra.working && running)
        let ran = working
        working = Orb.workingAfter(working, reply: reply)
        onReplied(reply, ran)
        switch reply {
        case .started(_, let text), .sent(let text, _): if isListening { sent.append(text) }
        case .stopped: recent("voice: stopped")
        case .done: recent("voice: done")
        default: break
        }
        // Its answer stays: it says what was not done.
        if case .done = reply, link.extra.undone { return }
        let line = VoiceWire.say(reply)
        if case .ready = reply, isListening { return } // already says where it talks to
        if panel.isVisible {
            panel.setStatus(line)
            if !isListening { hideSoon() }
        } else if case .ready = reply {
            return
        } else {
            say(line)
        }
    }

    private func problem(_ line: String) {
        listener.cancel()
        stopListening()
        panel.hide()
        say(line)
    }

    private func stopListening() {
        let was = utterance != nil
        watch?.invalidate()
        watch = nil
        utterance = nil
        prefix = ""
        followUp = false
        character?.setListening(false)
        panel.setListening(false)
        level = 0
        if was { DispatchQueue.main.async { [weak self] in self?.onIdle() } }
    }

    private func showPanel() {
        guard !panelHidden(), let place = character?.whereItShows else { return }
        panel.show(over: place.frame, on: place.screen)
    }

    private func hideSoon(after seconds: TimeInterval = 8) {
        hideLater?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.isListening else { return }
            self.panel.hide()
        }
        hideLater = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    /// Hands-free (a click on the mic, the wake word): once something was said, done when the sound has been quiet for
    /// 1.5 s after the speech (VoiceListener.quietSeconds, CompanionCore's Endpointer), or 3 s while the words so far are
    /// an unfinished thought ("Hi, please open…": Incomplete), so a pause to think does not split one request in two.
    /// Recognized words lag the voice, so the time since the last new words would wait longer than the person did; it
    /// still ends a request whose sound never read as speech (a quiet voice, a loud room), as before. Before any words, a
    /// long silence ends it; never past two minutes. Holding the shortcut, letting go sends. Words said with the wake word
    /// count as heard: until this listener hears speech of its own, the quiet runs from the wake word's last voice.
    private func watchSilence() {
        watch?.invalidate()
        watch = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            guard let self, self.isListening else { return }
            let quiet = Date().timeIntervalSince(self.lastWords)
            let long = Date().timeIntervalSince(self.startedAt) > 120
            let said = self.words.isEmpty ? self.prefix : self.words
            let soundQuiet: Double? = self.listener.quietSeconds ?? (self.heardAny ? nil : self.wakeVoiceAt.map { Date().timeIntervalSince($0) })
            let spoken = (self.heardAny || self.wakeVoiceAt != nil) && Endpointer.requestOver(after: said, soundQuiet: soundQuiet, fallbackQuiet: quiet)
            // A follow-up waits less for the first word: it was not asked for with the name.
            let silent = !self.heardAny && quiet > (self.followUp ? max(6, self.talkUntil.timeIntervalSince(self.startedAt)) : 8)
            if long || (self.mode == .toggle && (spoken || silent)) { self.finish() }
        }
    }

    // MARK: - A picture of it, for CI

    /// COMPANION_VOICE_DEMO: shows the listening state with these words arriving, without a microphone or an
    /// editor, so CI can take a picture of it.
    func demo(_ words: String) {
        character?.setListening(true)
        utterance = "demo"
        panel.setTranscript("")
        panel.setStatus("Talking to FriedLiver · shop")
        panel.setListening(true)
        showPanel()
        let parts = words.split(separator: " ").map(String.init)
        for i in 0...parts.count {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25 * Double(i)) { [weak self] in
                self?.words = parts.prefix(i).joined(separator: " ")
                self?.panel.setTranscript(parts.prefix(i).joined(separator: " "))
                let level = Float(0.35 + 0.5 * abs(sin(Double(i))))
                self?.level = level
                self?.panel.setLevel(level)
                self?.character?.setVoiceLevel(level)
                if i == parts.count { self?.panel.setStatus("Claude is on it: \(words)") }
            }
        }
        // A voice that goes on, so the bars move in the picture.
        for t in 0..<120 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1 * Double(t)) { [weak self] in
                guard let self, self.utterance == "demo" else { return }
                let level = Float(0.45 + 0.4 * abs(sin(Double(t) * 0.7)))
                self.level = level
                self.panel.setLevel(level)
                self.character?.setVoiceLevel(level)
            }
        }
    }
}
