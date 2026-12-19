import AppKit
import AVFoundation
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
    /// Whether the request runs in the editor (started or sent, until stopped, done or an error).
    private(set) var running = false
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
    private var watch: Timer?
    private var hideLater: DispatchWorkItem?
    /// A conversation (Talk): it listens again, with no name, until this (renewed by every word heard).
    private var talkUntil = Date.distantPast
    private var talking: Bool { talkUntil > Date() }

    /// How long it keeps listening after the last words (Wake Word › Keep Listening), 0 for off.
    static var talkSeconds: Int {
        Talk.seconds(saved: UserDefaults.standard.object(forKey: "talkSeconds") as? Int, keepListening: keepsListening)
    }

    private func extendTalk() {
        let seconds = VoiceController.talkSeconds
        talkUntil = seconds > 0 ? Date().addingTimeInterval(TimeInterval(seconds)) : .distantPast
    }

    /// A request went: listen again, without the name, while the conversation lasts (not while it speaks).
    private func listenOnInTalk() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in
            guard let self, self.talking, !self.isListening, !self.speech.isSpeaking, self.busy() == nil else { return }
            self.onSpokeReply()
        }
    }

    var isListening: Bool { utterance != nil }

    init() {
        listener.onPartial = { [weak self] text in self?.heard(text, final: false) }
        listener.onFinal = { [weak self] text in self?.heard(text, final: true) }
        listener.onLevel = { [weak self] level in
            self?.panel.setLevel(level)
            self?.character?.setVoiceLevel(level)
        }
        listener.onProblem = { [weak self] problem in self?.problem(problem.line) }
        link.onReply = { [weak self] reply in
            guard let self, !self.onNotesReply(reply) else { return }
            self.replied(reply)
        }
        link.onStarted = { [weak self] ok in
            guard let self else { return }
            if !ok { return self.problem("FriedLiver did not start: open it, then try again.") }
            if self.panel.isVisible { self.panel.setStatus(self.talkingTo) }
        }
        panel.onClose = { [weak self] in self?.close() }
        panel.onType = { [weak self] text in self?.type(text) }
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
            lastWords = Date()
            return
        }
        finish()
    }

    /// "Hey <name>" was heard (WakeListener): listen as a click on the mic does, the words after it first.
    func startFromWake(_ heard: String, to: String? = nil) {
        guard !isListening else { return }
        start(.toggle)
        self.to = isListening ? to : nil
        prefix = isListening ? heard : ""
        if !prefix.isEmpty { panel.setTranscript(prefix) }
    }

    func start(_ mode: Mode) {
        hideLater?.cancel()
        speech.stopSpeaking(at: .immediate) // you talk: it stops talking
        prefix = ""
        to = nil
        followUp = false
        if let why = busy() { return say(why) }
        // No FriedLiver window listens: start it hidden; what is said meanwhile goes once it listens.
        guard link.connect() || link.startEditor() else { return problem("Install FriedLiver first: I pass what you say to its agents.") }
        self.mode = mode
        sent = []
        words = ""
        recent("voice: listening")
        pressedAt = Date()
        startedAt = Date()
        lastWords = Date()
        heardAny = false
        utterance = ids.make()
        seq = 0
        extendTalk()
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
            self.listener.start()
            if self.listener.isListening { self.watchSilence() }
        }
    }

    private var talkingTo: String {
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

    private func heard(_ heardText: String, final: Bool) {
        guard let id = utterance else { return }
        let text = prefix.isEmpty ? heardText : heardText.isEmpty ? prefix : "\(prefix) \(heardText)"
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
            heardAny = true
            lastWords = Date()
            extendTalk()
        }
        link.send(final ? VoiceWire.ended(utterance: id, seq: seq, text: text, to: to) : VoiceWire.partial(utterance: id, seq: seq, text: text, to: to))
        seq += 1
        if final {
            let wasFollowUp = followUp
            stopListening()
            if text.isEmpty, wasFollowUp {
                talkUntil = .distantPast // nothing more: the conversation is over
                return panel.hide()
            }
            if text.isEmpty { panel.setStatus("I didn't catch that") } else { listenOnInTalk() }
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
            guard link.connect() else { return problem("Open FriedLiver first: I pass what you say to its agents.") }
            link.send(VoiceWire.stop())
            panel.setStatus("Stopping…")
            showPanel()
        }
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

    /// Typed into the panel: the same request gets it, as spoken words would.
    private func type(_ text: String) {
        guard link.connect() || link.startEditor() else { return problem("Install FriedLiver first: I pass what you type to its agents.") }
        recent("voice: typed")
        link.send(VoiceWire.typed(text))
        panel.setTranscript(text)
        panel.setStatus("Sending…")
        hideSoon(after: 20)
    }

    /// Speak Replies (Wake Word menu; on unless turned off): the answer said aloud, never while the mic listens.
    static var speaksReplies: Bool { UserDefaults.standard.object(forKey: "speakReplies") as? Bool ?? true }
    private let speech = AVSpeechSynthesizer()
    /// Keep Listening (Wake Word menu; on unless turned off): a conversation (Talk, talkSeconds): after a request goes and
    /// after each answer is said, it listens for more without the name (the owner, 2026-12-18: "always ready to listen, just asking a
    /// name to start, then it'll keep listening"). Silence ends it quietly and the wake word listens again.
    static var keepsListening: Bool { UserDefaults.standard.object(forKey: "keepListening") as? Bool ?? true }
    /// It finished saying an answer: the app frees the mic from the wake word, then calls listenAfterReply().
    var onSpokeReply: () -> Void = {}
    /// This listening is a follow-up after an answer: quiet means "nothing more", not "I didn't catch that".
    private var followUp = false
    private lazy var speechDone = SpeechDone { [weak self] in self?.spoke() }

    private func spoke() {
        guard VoiceController.talkSeconds > 0, !isListening, !speech.isSpeaking, busy() == nil else { return }
        onSpokeReply()
    }

    /// Listens for more, without the name; the quiet chosen under Keep Listening, or "that's all", ends it.
    func listenAfterReply() {
        guard !isListening else { return }
        start(.toggle)
        followUp = isListening
        if followUp { panel.setStatus("Listening… say “that's all” when you're done") }
    }

    private func speak(_ reply: VoiceReply) {
        guard VoiceController.speaksReplies, let words = VoiceWire.spoken(reply) else { return }
        if isListening {
            // Listening for more in a conversation, nothing said yet: the mic pauses for the answer, then listens
            // again once it is said (spoke). While the person is talking, the answer is only shown: never over them.
            guard followUp, !heardAny, let id = utterance else { return }
            listener.cancel()
            link.send(VoiceWire.cancel(utterance: id))
            stopListening()
        }
        speech.delegate = speechDone
        speech.stopSpeaking(at: .word)
        speech.speak(AVSpeechUtterance(string: words))
    }

    private func replied(_ reply: VoiceReply) {
        speak(reply)
        running = VoiceSession.running(running, after: reply)
        switch reply {
        case .started(_, let text), .sent(let text, _): if isListening { sent.append(text) }
        case .stopped: recent("voice: stopped")
        case .done: recent("voice: done")
        default: break
        }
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
        if was { DispatchQueue.main.async { [weak self] in self?.onIdle() } }
    }

    private func showPanel() {
        guard let place = character?.whereItShows else { return }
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

    /// Hands-free (a click on the mic): done after a pause once something was said, or a long silence; never past two minutes.
    private func watchSilence() {
        watch?.invalidate()
        watch = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            guard let self, self.isListening else { return }
            let quiet = Date().timeIntervalSince(self.lastWords)
            let long = Date().timeIntervalSince(self.startedAt) > 120
            // A follow-up waits less for the first word: it was not asked for with the name.
            if long || (self.mode == .toggle && (self.heardAny ? quiet > 2.5 : quiet > (self.followUp ? max(6, self.talkUntil.timeIntervalSince(self.startedAt)) : 8))) { self.finish() }
        }
    }

    /// Told when an answer has been said in full (not when it was cut off: you started talking).
    final class SpeechDone: NSObject, AVSpeechSynthesizerDelegate {
        private let done: () -> Void
        init(_ done: @escaping () -> Void) { self.done = done }
        func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
            DispatchQueue.main.async(execute: done)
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
                self?.panel.setTranscript(parts.prefix(i).joined(separator: " "))
                let level = Float(0.35 + 0.5 * abs(sin(Double(i))))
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
                self.panel.setLevel(level)
                self.character?.setVoiceLevel(level)
            }
        }
    }
}
