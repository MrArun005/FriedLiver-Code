import AppKit
import CompanionCore

/// "Take notes" of a call: both sides heard on this Mac (NotesRecorder), the text sent to FriedLiver, whose agent
/// makes the notes, saved as Markdown with the transcript folded under them. A one-time sheet comes first; while it
/// listens, a red dot on the character and a badge that can't be hidden; one click stops. If FriedLiver isn't
/// open, the transcript is saved and the notes are made when it is. The audio is never kept.
final class NotesController {
    weak var character: CharacterWindowController?
    /// The editor link (shared with voice, so answers come back on the same connection).
    var link: VoiceLinkClient?
    var say: (String) -> Void = { _ in }
    /// "Notes ready": the card that opens the file.
    var ready: (_ title: String, _ file: URL) -> Void = { _, _ in }
    /// It started or stopped (the menu, the bar and the menu-bar icon change).
    var changed: () -> Void = {}

    private let recorder = NotesRecorder()
    private let badge = NotesBadgeController()
    private var id: String?
    private var transcript: NotesTranscript?
    private var tick: Timer?
    private var stopping = false
    private var demoing = false
    private var asked: [String: Date] = [:]
    private var saidCommand: (command: NotesCommand, at: Date)?
    private var retry: Timer?
    private let pending = PendingNotes(folder: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Companion/pending-notes", isDirectory: true))

    var isOn: Bool { id != nil }
    var elapsed: TimeInterval { transcript.map { Date().timeIntervalSince($0.started) } ?? 0 }

    var folder: URL {
        get { UserDefaults.standard.string(forKey: "notesFolder").map { URL(fileURLWithPath: $0, isDirectory: true) } ?? NotesFile.defaultFolder() }
        set { UserDefaults.standard.set(newValue.path, forKey: "notesFolder") }
    }

    init() {
        badge.onStop = { [weak self] in self?.stop() }
        recorder.onSaid = { [weak self] who, text, at in self?.said(who, text, at) }
        recorder.onHearing = { [weak self] who, text in
            guard let self else { return }
            self.transcript?.hear(who, text)
            // "Stop taking notes" while your words are still being heard: once it has stayed the last thing said for
            // a second (so "stop taking notes on that later" does not stop it), it stops.
            if who == .you {
                let command = NotesCommand.lastClause(of: text)
                if command != self.saidCommand?.command { self.saidCommand = command.map { (command: $0, at: Date()) } }
            }
        }
        recorder.onProblem = { [weak self] why in self?.say(why) }
    }

    /// Calls whose notes were not made are asked for again while FriedLiver is open.
    func watchPending() {
        retry = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in self?.retryPending() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.retryPending() }
    }

    func toggle() { if isOn { stop() } else { start() } }

    // MARK: - Starting

    func start() {
        guard !isOn else { return }
        let agreed = UserDefaults.standard.integer(forKey: "notesConsent")
        guard NotesConsent.gate(agreed: agreed, ask: askConsent, agree: { UserDefaults.standard.set($0, forKey: "notesConsent") }) else { return say("Not taking notes") }
        VoiceListener.authorize { [weak self] problem in
            guard let self, !self.isOn else { return }
            // Without the microphone the others' side can still be taken; speech recognition is needed either way.
            if let problem, case .speechDenied = problem { return self.say(problem.line) }
            if let problem, case .unavailable = problem { return self.say(problem.line) }
            self.begin(microphone: problem == nil)
        }
    }

    /// The sheet: others in the call can't see it listening. Modal: nothing listens before it is answered.
    private func askConsent() -> Bool {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = NotesConsent.title
        alert.informativeText = NotesConsent.text + "\n\n" + NotesConsent.screenRecording + "\n\nNothing is posted into the meeting."
        alert.alertStyle = .warning
        alert.addButton(withTitle: NotesConsent.ok)
        alert.addButton(withTitle: NotesConsent.cancel)
        return alert.runModal() == .alertFirstButtonReturn
    }

    private func begin(microphone: Bool) {
        let started = Date()
        id = PendingCall.makeID(started)
        transcript = NotesTranscript(started: started)
        stopping = false
        demoing = false
        saidCommand = nil
        shown(true)
        recorder.start(microphone: microphone) { [weak self] you, others, problems in
            guard let self, self.isOn else { return }
            if !you, !others {
                self.id = nil
                self.transcript = nil
                self.shown(false)
                return self.say(problems.first ?? "Couldn't hear the call")
            }
            if !others { self.say(problems.last ?? "Only your side is in the notes") } else if !you { self.say("No microphone: only the others' side is in the notes") }
        }
    }

    private func said(_ who: NotesSpeaker, _ text: String, _ at: Date) {
        guard isOn, !demoing else { return }
        transcript?.add(who, text, at: at)
        // "Stop taking notes", said into your microphone, stops it.
        if who == .you, let command = NotesCommand(text) {
            switch command {
            case .stop: stop()
            case .soFar: soFar()
            case .start: break
            }
        }
    }

    // MARK: - Stopping

    /// One click: stop listening; the notes are made from what was heard.
    func stop() {
        guard isOn, !stopping else { return }
        if demoing {
            id = nil
            return shown(false)
        }
        stopping = true
        update()
        recorder.stop { [weak self] in self?.finish() }
    }

    private func finish() {
        guard let id, let transcript else { return }
        self.id = nil
        stopping = false
        shown(false)
        let segments = transcript.ordered
        guard !segments.isEmpty else { return say("I didn't hear anything, so there are no notes") }
        let dir = folder
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let name = NotesFile.freeName(NotesFile.name(transcript.started)) { FileManager.default.fileExists(atPath: dir.appendingPathComponent($0).path) }
            let call = PendingCall(id: id, started: transcript.started, ended: Date(), segments: segments, path: dir.appendingPathComponent(name).path)
            try write(call, notes: nil, waiting: "FriedLiver is making the notes…")
            try pending.save(call)
            ask(call, partial: false)
        } catch {
            say("I couldn't save the notes: \(error.localizedDescription)")
        }
    }

    /// "Notes so far": notes of what was heard until now; listening goes on.
    func soFar() {
        guard let id, let transcript, !transcript.isEmpty else { return say(isOn ? "Nothing heard yet" : "Not taking notes") }
        ask(PendingCall(id: id, started: transcript.started, ended: Date(), segments: transcript.ordered, path: ""), partial: true)
    }

    private func ask(_ call: PendingCall, partial: Bool) {
        guard let link, link.connect() else {
            if partial { return say("Open FriedLiver first: its agent makes the notes") }
            try? write(call, notes: nil, waiting: "FriedLiver wasn't open: the notes will be made when it is. The transcript is below.")
            return say("Transcript saved. I'll make the notes when FriedLiver is open")
        }
        asked[call.id] = Date()
        link.send(VoiceWire.notes(id: call.id, partial: partial, started: call.started, ended: call.ended, segments: call.segments))
        say(partial ? "Making the notes so far…" : "Making the notes…")
    }

    private func write(_ call: PendingCall, notes: String?, waiting: String? = nil) throws {
        let text = NotesFile.markdown(notes: notes, segments: call.segments, started: call.started, ended: call.ended, waiting: waiting)
        try Data(text.utf8).write(to: URL(fileURLWithPath: call.path), options: .atomic)
    }

    private func retryPending() {
        let waiting = pending.all().filter { Date().timeIntervalSince(asked[$0.id] ?? .distantPast) > 600 }
        guard !waiting.isEmpty, let link, link.connect() else { return }
        for call in waiting {
            guard FileManager.default.fileExists(atPath: call.path) else { pending.done(call.id); continue } // deleted: nothing to fill in
            asked[call.id] = Date()
            link.send(VoiceWire.notes(id: call.id, partial: false, started: call.started, ended: call.ended, segments: call.segments))
        }
    }

    /// The editor's answers about notes. True when it was one.
    func handle(_ reply: VoiceReply) -> Bool {
        switch reply {
        case .notesWorking: return true
        case .notesError(let id, let message):
            asked[id] = nil
            say("No notes: \(message)")
            return true
        case .notes(let id, let partial, let markdown):
            if partial {
                guard id == self.id, let transcript else { return true }
                let file = folder.appendingPathComponent(NotesFile.name(transcript.started).replacingOccurrences(of: ".md", with: " (so far).md"))
                do {
                    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                    try write(PendingCall(id: id, started: transcript.started, ended: Date(), segments: transcript.ordered, path: file.path), notes: markdown)
                    ready("Notes so far ready", file)
                } catch { say("I couldn't save the notes: \(error.localizedDescription)") }
                return true
            }
            guard let call = pending.all().first(where: { $0.id == id }) else { return true } // already saved
            do {
                try write(call, notes: markdown)
                pending.done(id)
                asked[id] = nil
                ready("Notes ready", URL(fileURLWithPath: call.path))
            } catch { say("I couldn't save the notes: \(error.localizedDescription)") }
            return true
        default: return false
        }
    }

    // MARK: - Showing it

    private func shown(_ on: Bool) {
        character?.setRecording(on)
        tick?.invalidate()
        tick = nil
        if on {
            update()
            tick = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.update() }
        } else {
            badge.hide()
        }
        changed()
    }

    private func update() {
        guard isOn else { return }
        if let said = saidCommand, Date().timeIntervalSince(said.at) >= 1 {
            saidCommand = nil
            switch said.command {
            case .stop: return stop()
            case .soFar: soFar()
            case .start: break
            }
        }
        badge.set(NotesClock.indicator(elapsed), stopping: stopping)
        follow()
    }

    /// The badge follows the character, and comes back to the front each second.
    func follow() {
        guard isOn, let place = character?.whereItShows else { return }
        badge.show(beside: place.frame, on: place.screen)
    }

    // MARK: - A picture of it, for CI

    /// COMPANION_NOTES_DEMO: `consent` shows the one-time sheet; `recording` the indicator running.
    func demo(_ what: String) {
        if what == "consent" {
            _ = askConsent()
            return
        }
        let started = Date().addingTimeInterval(-754) // "12:34"
        id = "mdemo"
        demoing = true
        transcript = NotesTranscript(started: started)
        transcript?.add(.others, "Can you send the draft by Friday?", at: Date().addingTimeInterval(-9))
        character?.bringOut()
        shown(true)
    }
}
