import AppKit
import Carbon.HIToolbox
import CompanionCore

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let clipboard = ClipboardWatcher()
    private let apps = RecentAppsWatcher()
    private let shortcuts = Shortcuts()
    private let store = CharacterStore()
    private let stage = StageController()
    private let updater = Updater()
    private let battery = BatteryWatcher()
    private let countdown = TimerKeeper()
    private let playing = NowPlaying()
    private let agents = AgentsWatcher()
    private let reacher = Reacher()
    private let promptBox = PromptPanelController()
    private let claude = ClaudeCodeListener()
    private let cards = CardsController()
    /// The one voice, shared with the editor's answers.
    private var speaker: VoiceSpeaker { voice.speaker }
    private var voiceConversationActive = false
    private var awayTimer: Timer?
    private var shelf = Shelf(paths: UserDefaults.standard.stringArray(forKey: "shelf") ?? [])
    private var lastNod = Date.distantPast
    private var statusItem: NSStatusItem?
    private var character: CharacterWindowController?
    private var hotKey: GlobalHotKey?
    private let voice = VoiceController()
    private var voiceKey: GlobalHotKey?
    private let notes = NotesController()
    private let wake = WakeListener()
    /// The setup (SetupWindow.swift), and the character chosen in FriedLiver's setup, checked every 2 s.
    private let setup = SetupWindowController()
    /// Maya at the top (OrbPanel.swift): the orb, always there while the Companion runs.
    private let orb = OrbController()
    /// The microphone and speech recognition as macOS last said (asked every 2 s, for the orb).
    private var voiceAccess: (microphone: FirstRun.Access, speech: FirstRun.Access) = (.notAsked, .notAsked)
    /// Accurate Speech's model downloading: how far, in percent; nil when not downloading.
    private var accurateProgress: Int?
    /// Voice › Maya in the open menu, so its words follow the download while the menu shows.
    private weak var mayaVoiceItem: NSMenuItem?
    private var sharedTimer: Timer?
    private var notesKey: GlobalHotKey?
    /// ⌃⌥M mutes or unmutes the wake word from any app.
    private var wakeMuteKey: GlobalHotKey?
    private lazy var appleAgent = AppleAgent(
        onTimer: { [weak self] minutes in self?.countdown.start(minutes: minutes) },
        onAct: { [weak self] in
            guard let c = self?.character else { return }
            if c.hasAct { c.showAct() } else { c.showMove() }
        },
        onStatus: { [weak self] status in
            DispatchQueue.main.async { self?.character?.say(status, sticky: true) }
        }
    )
    /// ⌃⌥F starts a session (and, pressed again during a run, stops it); ⌃⌥T switches it between voice and typing.
    private var sessionKey: GlobalHotKey?
    private var switchKey: GlobalHotKey?
    /// The Companion's last actions by fixed name only, for Send Feedback.
    private var recent = Feedback.Recent()

    func applicationDidFinishLaunching(_ notification: Notification) {
        keepOne()
        clipboard.start()
        apps.start()
        shortcuts.refresh()
        updater.onWorking = { [weak self] downloading in self?.character?.showUpdating(downloading) }
        updater.start()

        stage.load(store.moves())
        appleAgent.prewarm()
        let controller = CharacterWindowController(store: store, stage: stage, actions: { [weak self] in self?.toolbarActions() ?? [] })
        controller.menu = { [weak self] in
            let menu = NSMenu()
            menu.delegate = self // filled as it opens, the same as the menu bar's
            return menu
        }
        controller.dropped = { [weak self] files, text in self?.takeDrop(files, text) }
        // The helper (the small character with the tools) is hidden unless Show the Helper is ticked: kept, out of
        // sight; what it says goes to the orb's chip, and what stands over it stands over the orb.
        controller.hidden = onlyMaya
        controller.sayInstead = { [weak self] text, sticky, onClick in self?.orb.note(text, sticky: sticky, onClick: onClick) }
        controller.standIn = { [weak self] in self?.orb.whereItShows }
        controller.cameOut = { [weak self] in
            guard let self, self.reactions else { return }
            self.character?.say(Lines.greeting(hour: Calendar.current.component(.hour, from: Date())))
        }
        controller.show()
        character = controller
        // ⇧⌘Space, from anywhere, summons the character: out it comes, and it does its move.
        hotKey = GlobalHotKey(keyCode: UInt32(kVK_Space), modifiers: UInt32(cmdKey | shiftKey)) { [weak self] in self?.character?.summon() }
        comeAlive()
        // Talking to FriedLiver: hold the shortcut (⌥Space unless changed) or click the mic on the bar.
        voice.character = controller
        voice.say = { [weak self] line in self?.character?.say(line, sticky: true) }
        // With only the orb, the panel over the character never shows: the words and answers show in the orb's chip.
        voice.panelHidden = { [weak self] in self?.onlyMaya ?? false }
        voice.typeInstead = { [weak self] draft in self?.orb.openTypeBox(draft) }
        voice.muted = { [weak self] in self?.wakeMuted ?? false }
        voice.wakeNames = { [weak self] in [self?.wakeName ?? Wake.defaultName] + (VoiceLinkClient.current()?.agents ?? []) }
        if UserDefaults.standard.bool(forKey: "accurateSpeech") { WhisperRunner.shared.prepare(progress: { _ in }, done: { _ in }) }
        // Maya's own voice, when it is already on this Mac (checked by SHA-256 first); nothing is downloaded here.
        if MayaInstaller.supported { prepareMaya(download: false) }
        controller.clickedWhileListening = { [weak self] in self?.voice.finish() }
        registerVoiceKey()
        voice.recent = { [weak self] name in self?.recent.add(name) }
        sessionKey = GlobalHotKey(keyCode: UInt32(kVK_ANSI_F), modifiers: UInt32(controlKey | optionKey)) { [weak self] in self?.voice.session() }
        switchKey = GlobalHotKey(keyCode: UInt32(kVK_ANSI_T), modifiers: UInt32(controlKey | optionKey)) { [weak self] in self?.voice.switchMode() }
        if let words = ProcessInfo.processInfo.environment["COMPANION_VOICE_DEMO"], !words.isEmpty {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.voice.demo(words) }
        }
        // Taking notes of a call: the menu, the red tile on the bar, ⌃⌥N, or say "take notes".
        notes.character = controller
        notes.link = voice.link
        notes.say = { [weak self] line in self?.character?.say(line, sticky: true) }
        notes.ready = { [weak self] title, file in self?.notesReady(title, file) }
        notes.changed = { [weak self] in self?.notesChanged() }
        voice.onNotesReply = { [weak self] reply in self?.notes.handle(reply) ?? false }
        voice.onNotesCommand = { [weak self] command in
            switch command {
            case .start: self?.notes.start()
            case .stop: self?.notes.stop()
            case .soFar: self?.notes.soFar()
            }
        }
        voice.busy = { [weak self] in self?.notes.isOn == true ? "Taking notes: say \"stop taking notes\", or click the red dot" : nil }
        notesKey = GlobalHotKey(keyCode: UInt32(kVK_ANSI_N), modifiers: UInt32(controlKey | optionKey)) { [weak self] in
            self?.recent.add(self?.notes.isOn == true ? "notes: stopped" : "notes: started")
            self?.notes.toggle()
        }
        notes.watchPending()
        if let what = ProcessInfo.processInfo.environment["COMPANION_NOTES_DEMO"], !what.isEmpty {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.notes.demo(what) }
        }

        // The menu bar has the same things as a menu: the way back to a character tucked away or behind a window.
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "figure.wave", accessibilityDescription: "Companion")
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        statusItem = item
        setUpWake()
        setUpOrb()
        setUpFirstRun()
    }

    // MARK: - Maya at the top (OrbPanel.swift, CompanionCore/Orb.swift)

    /// The helper hidden, only the orb: on unless Show the Helper (capture, copy, read) is ticked, also for an install
    /// from before it existed. Stored as "onlyMaya" (the switch's name when it said Only Maya), so an install that
    /// turned Only Maya off still shows the helper.
    private var onlyMaya: Bool { Orb.onlyMaya(saved: UserDefaults.standard.object(forKey: "onlyMaya") as? Bool) }

    private func setUpOrb() {
        refreshVoiceAccess()
        orb.state = { [weak self] in self?.orbInput() ?? Orb.Input() }
        orb.words = { [weak self] in self?.voice.heardWords ?? "" }
        // Play: talk now, no name needed (as the menu's Talk to FriedLiver); muted, it listens again first.
        orb.onListen = { [weak self] in
            guard let self else { return }
            if !self.voice.isListening, self.wakeMuted { self.toggleWakeMute() }
            self.recent.add("orb: listen")
            self.voice.toggle()
        }
        orb.sound = { [weak self] in
            guard let self, Orb.voiceOk(microphone: self.voiceAccess.microphone, speech: self.voiceAccess.speech) else { return .none }
            return self.wakeMuted ? .muted : self.voice.isListening || self.wake.isOn || self.voice.ears.isOpen ? .open : .closed
        }
        orb.onMute = { [weak self] in self?.toggleWakeMute() }
        orb.onStop = { [weak self] in
            self?.voiceConversationActive = false
            self?.voice.stopAll()
        }
        promptBox.willListen = { [weak self] in self?.speaker.stop() }
        orb.onSend = { [weak self] text, done in
            guard let self else { return done(false) }
            self.voice.type(text, done: done)
        }
        orb.onOpen = { AgentsWatcher.openEditor() }
        orb.onSetUp = { [weak self] in self?.setup.show() }
        // "Done" a moment once a request voice started is answered or done (Orb.ackAfter).
        voice.onReplied = { [weak self] reply, ran in self?.orb.replied(reply, wasWorking: ran, undone: self?.voice.leftUndone == true) }
        orb.menu = { [weak self] in
            let menu = NSMenu()
            menu.delegate = self // filled as it opens, the same as the menu bar's
            return menu
        }
        orb.moved = { [weak self] in
            self?.voice.follow()
            self?.notes.follow()
        }
        orb.show()
        // Once: who she is and where her setup is.
        if onlyMaya, !UserDefaults.standard.bool(forKey: "orbIntroduced") {
            UserDefaults.standard.set(true, forKey: "orbIntroduced")
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
                self?.orb.note(Orb.introNote, sticky: true)
            }
        }
    }

    private func refreshVoiceAccess() {
        voiceAccess = (SetupWindowController.microphone(), SetupWindowController.speech())
    }

    /// What the orb shows comes from the same state the voice panel shows: listening, the words heard, the answer said,
    /// the request running, and the editor's tasks.
    private func orbInput() -> Orb.Input {
        Orb.Input(voiceOk: Orb.voiceOk(microphone: voiceAccess.microphone, speech: voiceAccess.speech), wakeOn: wakeOn, muted: wakeMuted,
                  hearing: voice.isListening, level: Double(voice.level), speaking: voice.isSpeaking, working: voice.working,
                  name: wakeName, bare: false, tasks: agents.chats, held: voice.held) // it says "Hey Maya"; her name alone wakes her too
    }

    /// The helper hidden (on): it goes (and the panel over it); shown (off): it comes back where it was. The wake word
    /// stays "Hey Maya" either way.
    private func setOnlyMaya(_ on: Bool) {
        UserDefaults.standard.set(on, forKey: "onlyMaya")
        recent.add(on ? "helper: hidden" : "helper: shown")
        character?.hidden = on
        voice.panelHiddenChanged()
        setup.changed()
        character?.say(on ? "The helper is hidden: just Maya at the top. Show the Helper in the menu bar brings it back." : "Here to help: capture, copy, read. Show the Helper in the menu bar hides me again.", sticky: true)
    }

    /// Talking needs: the microphone, speech recognition, and a way to call her.
    private func missingNow() -> [FirstRun.Need] {
        FirstRun.missing(microphone: SetupWindowController.microphone(), speech: SetupWindowController.speech(), wakeOn: wakeOn, shortcut: voiceShortcut != nil)
    }

    // MARK: - The toolbar beside the character

    /// One button per thing it does; each opens one flat list under itself.
    private func toolbarActions() -> [ToolbarAction] {
        shortcuts.refresh() // for the next time; this one shows the names read last
        var actions = [
            ToolbarAction(symbol: "mic.fill", label: voiceLabel) { [weak self] _ in self?.voice.toggle() },
            ToolbarAction(symbol: notes.isOn ? "stop.circle.fill" : "record.circle", label: notes.isOn ? "Stop taking notes" : "Take notes of a call (⌃⌥N)") { [weak self] _ in self?.notes.toggle() },
            ToolbarAction(symbol: "bolt.fill", label: "Shortcuts") { [weak self] view in self?.open(self?.shortcutItems() ?? [], under: view) },
            ToolbarAction(symbol: "doc.on.clipboard", label: "Clipboard history") { [weak self] view in self?.open(self?.clipboardItems() ?? [], under: view) },
            ToolbarAction(symbol: shelf.items.isEmpty ? "tray" : "tray.full", label: shelf.items.isEmpty ? "Shelf: drop files or text on me" : "Shelf (\(shelf.items.count))") { [weak self] view in self?.shelfButton(view) },
            ToolbarAction(symbol: "camera.viewfinder", label: "Capture the screen") { [weak self] view in self?.open(self?.captureItems() ?? [], under: view) },
            ToolbarAction(symbol: "timer", label: timerLabel) { [weak self] view in self?.open(self?.timerItems() ?? [], under: view) },
            ToolbarAction(symbol: "music.note", label: "Now playing") { [weak self] view in
                self?.startPlaying()
                self?.open(self?.playingItems() ?? [], under: view)
            },
            ToolbarAction(symbol: "clock.arrow.circlepath", label: "Recent apps") { [weak self] view in self?.open(self?.recentAppItems() ?? [], under: view) },
            ToolbarAction(symbol: "person.crop.circle", label: "Look") { [weak self] view in self?.open(self?.characterItems() ?? [], under: view) },
        ]
        if character?.hasMove == true {
            actions.append(ToolbarAction(symbol: "sparkles", label: "Do its move") { [weak self] _ in self?.character?.showMove() })
        }
        if character?.isPlaced == true {
            actions.append(ToolbarAction(symbol: "wand.and.stars", label: "Use its power") { [weak self] _ in
                guard let c = self?.character else { return }
                c.hasAct ? c.showAct() : c.usePower()
            })
        }
        actions.append(ToolbarAction(symbol: "brain.head.profile", label: "Ask Apple Intelligence") { [weak self] _ in self?.askAppleAgent() })
        actions.append(ToolbarAction(symbol: "ear", label: "Tell Apple Intelligence by voice") { [weak self] _ in self?.askAppleAgent(listen: true) })
        actions.append(ToolbarAction(symbol: "paperplane", label: "Prompt an app") { [weak self] view in self?.open(self?.appsItems() ?? [], under: view) })
        actions.append(ToolbarAction(symbol: agents.waiting > 0 ? "person.crop.circle.badge.exclamationmark" : "person.2", label: agentsLabel) { [weak self] view in self?.open(self?.agentItems() ?? [], under: view) })
        if let update = updater.available {
            actions.append(ToolbarAction(symbol: "arrow.down.circle.fill", label: "Update to \(update.version)") { [weak self] view in self?.open(self?.updateItems() ?? [], under: view) })
        }
        if character?.isPlaced == true {
            actions.append(ToolbarAction(symbol: "arrow.down.to.line", label: "Tuck away at the bottom") { [weak self] _ in self?.character?.tuckAway() })
        }
        // The three dots: everything, as the menu bar and a right-click have it (Quit too: the menu bar's icon
        // can be out of sight behind the notch).
        actions.append(ToolbarAction(symbol: "ellipsis.circle", label: "More") { [weak self] view in
            guard let self else { return }
            let all = NSMenu()
            self.menuNeedsUpdate(all)
            let items = all.items
            all.removeAllItems()
            self.open(items, under: view)
        })
        return actions
    }

    private func open(_ items: [NSMenuItem], under view: NSView) {
        let menu = NSMenu()
        menu.autoenablesItems = false
        items.forEach(menu.addItem)
        character?.listOpen = true
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: -6), in: view)
        character?.listOpen = false
    }

    // MARK: - Voice

    /// The saved hold-to-talk shortcut, or nil when it is off.
    private var voiceShortcut: VoiceShortcut? { VoiceShortcut.named(UserDefaults.standard.string(forKey: "voiceShortcut")) }

    private var voiceLabel: String {
        voiceShortcut.map { "Talk to FriedLiver (or hold \($0.title.dropFirst(5)))" } ?? "Talk to FriedLiver"
    }

    /// Hold the key to talk, let go to send.
    private func registerVoiceKey() {
        voiceKey = nil
        guard let key = voiceShortcut else { return }
        voiceKey = GlobalHotKey(keyCode: key.keyCode, modifiers: key.modifiers, action: { [weak self] in self?.voice.press() }, release: { [weak self] in self?.voice.release() })
        if voiceKey == nil { character?.say("\(key.title.replacingOccurrences(of: "Hold ", with: "")) is taken by another app. Pick another under Voice Shortcut in the menu bar.", sticky: true) }
    }

    private func voiceShortcutItem() -> NSMenuItem {
        let saved = UserDefaults.standard.string(forKey: "voiceShortcut") ?? VoiceShortcut.standard.id
        var items = VoiceShortcut.all.map { key -> NSMenuItem in
            let item = action(key.title) { [weak self] in
                UserDefaults.standard.set(key.id, forKey: "voiceShortcut")
                self?.registerVoiceKey()
            }
            item.state = saved == key.id ? .on : .off
            return item
        }
        let off = action("Off") { [weak self] in
            UserDefaults.standard.set("off", forKey: "voiceShortcut")
            self?.registerVoiceKey()
        }
        off.state = saved == "off" ? .on : .off
        items.append(off)
        items.append(.separator())
        items.append(note("Heard on this Mac only; the audio is never kept"))
        return submenu("Voice Shortcut", symbol: "mic", help: "Hold to talk to FriedLiver", items: items)
    }

    // MARK: - The wake word ("Hey <name>", off until turned on)

    private var wakeOn: Bool { UserDefaults.standard.bool(forKey: "wakeWord") }
    /// Muted: the wake word stays on but does not listen until unmuted (one click in the menu, or ⌃⌥M).
    private var wakeMuted: Bool { UserDefaults.standard.bool(forKey: "wakeMuted") }
    /// Her name alone wakes her, always ("Maya, open Notes", "Maya, Maya"), as well as "Hey Maya": only as the first thing
    /// said ("I told Maya" does not). The Name Alone switch of before is gone; a "wakeBare" kept by an older version is
    /// not read. The screen still says "Hey Maya".
    private var wakeBareNow: Bool { Wake.bareAllowed(wakeName) }
    private var wakeSensitivity: WakeSensitivity { WakeSensitivity(stored: UserDefaults.standard.string(forKey: "wakeSensitivity")) }
    /// Maya, always: not the helper's look, and not a name of the person's own (a "wakeName" kept by an older version
    /// is left in the defaults and not read).
    private var wakeName: String { FirstRun.maya }

    private func setUpWake() {
        wake.onWake = { [weak self] heard, to, voiceAt in self?.voice.startFromWake(heard, to: to, voiceAt: voiceAt) }
        wake.onProblem = { [weak self] problem in
            UserDefaults.standard.set(false, forKey: "wakeWord")
            self?.character?.say(problem.line, sticky: true)
            self?.wakeChanged()
        }
        // The menu-bar icon follows whether it really listens (it starts once macOS has said yes).
        wake.onState = { [weak self] in DispatchQueue.main.async { self?.wakeChanged() } }
        wakeMuteKey = GlobalHotKey(keyCode: UInt32(kVK_ANSI_M), modifiers: UInt32(controlKey | optionKey)) { [weak self] in self?.toggleWakeMute() }
        // After each request it listens for the wake word again.
        voice.onIdle = { [weak self] in self?.listenForWake() }
        // Once it has said an answer, it listens for more without the name (Keep Listening), when the wake word is.
        voice.onSpokeReply = { [weak self] in
            guard let self, self.wakeOn, !self.wakeMuted, !self.notes.isOn else { return }
            self.wake.stop()
            self.voice.listenAfterReply()
            if !self.voice.isListening { self.listenForWake() }
        }
        listenForWake()
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in self?.voice.startBehind() }
        voice.ears.feedFromEnvironment(connect: { [weak self] in _ = self?.voice.link.connect() }, mute: { [weak self] in self?.toggleWakeMute() })
    }

    /// The one control of the microphone, ⌃⌥M from any app, the menu or the orb: muted, every microphone of hers is closed at
    /// once (her name, a request being heard, which is dropped, "stop" and "wait", and notes, which end).
    private func toggleWakeMute() {
        UserDefaults.standard.set(!wakeMuted, forKey: "wakeMuted")
        wake.stop()
        if wakeMuted {
            voice.mute()
            if notes.isOn { notes.toggle() }
        }
        voice.updateEars()
        listenForWake()
        character?.say(wakeMuted ? "Microphone muted. ⌃⌥M, or the microphone on the orb, to hear again." : wakeOn ? Wake.listeningLine(wakeName) : "Microphone on again.", sticky: true)
    }

    private func setWakeSensitivity(_ s: WakeSensitivity) {
        UserDefaults.standard.set(s.rawValue, forKey: "wakeSensitivity")
        wake.stop()
        listenForWake()
    }

    /// On when the setting is, and the microphone is free (not hearing a request, not taking notes).
    private func listenForWake() {
        if !wakeOn || wakeMuted || notes.isOn {
            wake.stop()
        } else if !voice.isListening {
            wake.name = wakeName
            wake.agents = VoiceLinkClient.current()?.agents ?? []
            wake.sensitivity = wakeSensitivity
            wake.bare = wakeBareNow
            wake.start()
        }
        wakeChanged()
    }

    private func setWake(on: Bool) {
        UserDefaults.standard.set(on, forKey: "wakeWord")
        wake.stop()
        listenForWake()
        character?.say(on ? "\(Wake.listeningLine(wakeName)). Say it, then what you want; heard on this Mac only." : "The wake word is off.", sticky: true)
    }

    private func wakeItem() -> NSMenuItem {
        let phrase = Wake.phrase(wakeName)
        let toggle = action(wakeOn ? "Listening for “\(phrase)”" : "Listen for “\(phrase)”", help: wakeOn ? "Click to stop listening" : "Off until you turn it on") { [weak self] in
            guard let self else { return }
            self.setWake(on: !self.wakeOn)
        }
        toggle.state = wakeOn ? .on : .off
        return submenu("Wake Word", symbol: "waveform", help: wakeOn ? Wake.listeningLine(wakeName) : "Say “\(phrase)” to talk", items: [
            toggle,
            note("“\(wakeName)” alone wakes her too, as the first thing you say"),
            submenu("Sensitivity", symbol: "dial.medium", help: wakeSensitivity.title, items: WakeSensitivity.allCases.map { level in
                let item = action(level.title) { [weak self] in self?.setWakeSensitivity(level) }
                item.state = level == wakeSensitivity ? .on : .off
                return item
            }),
            .separator(),
            note("Heard on this Mac only; the audio is never kept"),
            note("Listens while on, so it uses some battery"),
            .separator(),
            accurateSpeechItem(),
            assistantItem(),
            chatItem(),
            projectTasksItem(),
            testRouteItem(),
            speakRepliesItem(),
            keepListeningItem(),
            behindItem(),
        ])
    }

    /// The answer said aloud ("Claude is on it.", "Stopped.", what a named agent says); on unless turned off.
    private func assistantItem() -> NSMenuItem {
        let on = VoiceController.assistantEnabled
        let item = action("Maya Assistant (ChatGPT + App Control)", help: "Use one Codex session for conversation and screen tasks through FriedLiver.") { [weak self] in
            self?.voice.stopChat()
            UserDefaults.standard.set(!on, forKey: "mayaAssistant")
            self?.character?.say(on ? "Maya Assistant off." : "Maya can read and operate apps through FriedLiver. Review permissions in the editor.", sticky: true)
        }
        item.state = on ? .on : .off
        return item
    }

    private func projectTasksItem() -> NSMenuItem {
        let on = VoiceController.projectTasks
        let item = action("Maya Project Tasks (Codex)", help: "Use ChatGPT Answers with one trusted FriedLiver folder.") { [weak self] in
            UserDefaults.standard.set(!on, forKey: "projectTasks")
            self?.character?.say(on ? "Project routing off." : "Open one trusted project in FriedLiver.", sticky: true)
        }
        item.state = on ? .on : .off
        return item
    }

    private func testRouteItem() -> NSMenuItem {
        let on = VoiceController.routeTests
        let item = action("Route Test Commands to FriedLiver", help: "In ChatGPT Answers, use the open editor’s agent and permissions for explicit test commands.") { [weak self] in
            UserDefaults.standard.set(!on, forKey: "routeTests")
            self?.character?.say(on ? "Test routing off." : "Test commands use the editor’s agent. Choose Codex there for ChatGPT sign-in.", sticky: true)
        }
        item.state = on ? .on : .off
        return item
    }

    private func chatItem() -> NSMenuItem {
        let on = VoiceController.chatEnabled
        let item = action("ChatGPT Answers (Codex)", help: "Send questions to signed-in Codex. Turn off for editor tasks.") { [weak self] in
            self?.voice.stopChat()
            UserDefaults.standard.set(!on, forKey: "codexChat")
            self?.character?.say(on ? "Back to FriedLiver." : "Questions go to ChatGPT. Test routing is a separate option.", sticky: true)
        }
        item.state = on ? .on : .off
        return item
    }

    private func behindItem() -> NSMenuItem {
        let on = VoiceController.keepsBehind
        let item = action("Keep FriedLiver Running Behind Me", help: "Starts FriedLiver hidden with me, and again when it stops unexpectedly") { [weak self] in
            UserDefaults.standard.set(!on, forKey: "behind")
            if !on { self?.voice.startBehind() }
        }
        item.state = on ? .on : .off
        return item
    }
    private func speakRepliesItem() -> NSMenuItem {
        let on = VoiceController.speaksReplies
        let item = action("Speak Replies", help: "Says the answer aloud, in the voice picked under Voice") { [weak self] in
            UserDefaults.standard.set(!on, forKey: "speakReplies")
            self?.character?.say(on ? "I'll answer on screen only." : "I'll say my answers aloud.", sticky: true)
        }
        item.state = on ? .on : .off
        return item
    }

    private func keepListeningItem() -> NSMenuItem {
        let now = VoiceController.talkSeconds
        func label(_ sec: Int) -> String {
            sec == 0 ? "Off: the name each time" : sec < 60 ? "\(sec) seconds of quiet" : "\(sec / 60) minute\(sec > 60 ? "s" : "") of quiet"
        }
        return submenu("Keep Listening", symbol: "ear", help: now == 0 ? "Off" : "Until \(label(now)), or “that's all”", items: Talk.windows.map { sec in
            let item = action(label(sec)) { [weak self] in
                UserDefaults.standard.set(sec, forKey: "talkSeconds")
                UserDefaults.standard.set(sec > 0, forKey: "keepListening")
                self?.character?.say(sec > 0 ? "After you talk I'll keep listening until \(label(sec)), or you say “that's all”: no name needed." : "I'll wait for the name each time.", sticky: true)
            }
            item.state = sec == now ? .on : .off
            return item
        })
    }

    /// Voice › Maya's words: ready, downloading (how far), or what picking her does.
    private func mayaVoiceLabel() -> String {
        if speaker.maya.ready { return "Maya" }
        if let pct = MayaInstaller.shared.progress { return "Downloading Maya's voice… \(pct)%" }
        return "Maya (downloads her voice once, \(MayaDownload.sizeLabel))"
    }

    /// Maya's own voice on this Mac (MayaInstaller): loaded when her files are already here, downloaded first when
    /// `download` (she was picked). Once loaded she is the voice unless another was picked (VoiceDefault). A failure
    /// leaves the Mac's voice speaking and says why, in plain words, when she was picked.
    private func prepareMaya(download: Bool) {
        var shown = -1
        MayaInstaller.shared.prepare(speaker.maya, download: download, progress: { [weak self] pct in
            guard let self else { return }
            self.mayaVoiceItem?.title = self.mayaVoiceLabel()
            let step = pct / 10 * 10
            if step != shown, step < 100 { shown = step; self.character?.say("Downloading Maya's voice… \(step)% of \(MayaDownload.sizeLabel)", sticky: true) }
        }, done: { [weak self] why in
            guard let self else { return }
            self.mayaVoiceItem?.title = self.mayaVoiceLabel()
            guard download else { return }
            if let why {
                self.character?.say("Couldn't get Maya's voice (\(why)); the Mac's voice speaks for her.", sticky: true)
            } else {
                self.character?.say("Maya's own voice is on this Mac.", sticky: true)
                self.speaker.speak("Hi, I'm Maya. This is my own voice, made on this Mac.")
            }
        })
    }

    /// whisper.cpp for the request (off by default on the Mac): its model is downloaded once, checked by SHA-256.
    private func accurateSpeechItem() -> NSMenuItem {
        let on = UserDefaults.standard.bool(forKey: "accurateSpeech")
        let item = action("Accurate Speech (whisper.cpp)", help: WhisperRunner.shared.binary == nil ? "Not in this build" : "On this Mac; downloads an 82 MB model once") { [weak self] in
            self?.setAccurateSpeech(!on)
        }
        item.state = on ? .on : .off
        item.isEnabled = WhisperRunner.shared.binary != nil
        return item
    }

    /// Accurate Speech on (its model downloaded once, checked by SHA-256) or off; from the menu or the setup.
    private func setAccurateSpeech(_ on: Bool) {
        UserDefaults.standard.set(on, forKey: "accurateSpeech")
        guard on else { return character?.say("Accurate Speech is off: Apple's on-device recognizer hears requests.", sticky: true) ?? () }
        var shown = -1
        if !WhisperRunner.shared.isReady, WhisperRunner.shared.binary != nil { accurateProgress = 0 }
        WhisperRunner.shared.prepare(progress: { [weak self] pct in
            self?.accurateProgress = pct
            let step = pct / 10 * 10
            if step != shown, step < 100 { shown = step; self?.character?.say("Getting the speech model: \(step)% of 82 MB", sticky: true) }
        }, done: { [weak self] why in
            self?.accurateProgress = nil
            self?.character?.say(why.map { "Couldn't get the speech model (\($0)); Apple's recognizer hears requests." } ?? "Accurate Speech is on: whisper.cpp hears requests on this Mac; the audio is never kept.", sticky: true)
        })
    }

    /// Accurate Speech for the setup: its state in words, and what its button does.
    private func accurateState() -> (words: String, button: String?) {
        guard WhisperRunner.shared.binary != nil else { return ("Not in this build", nil) }
        if let pct = accurateProgress { return ("Getting the model: \(pct)%", nil) }
        guard UserDefaults.standard.bool(forKey: "accurateSpeech") else { return ("Off", "Turn On and Download…") }
        return WhisperRunner.shared.isReady ? ("✓ On", nil) : ("On; its model is not here yet", "Download…")
    }

    /// The menu-bar icon, always visible: a red dot while notes are taken; with the wake word on, a filled wave while
    /// it listens, a crossed-out mic while muted, an empty wave while the microphone is busy (WakeIndicator).
    private func wakeChanged() {
        guard !notes.isOn else { return }
        let button = statusItem?.button
        let shown = WakeIndicator.state(on: wakeOn, muted: wakeMuted, listening: wake.isOn).symbol(phrase: Wake.phrase(wakeName))
        button?.image = NSImage(systemSymbolName: shown.name, accessibilityDescription: shown.words)
        button?.toolTip = shown.words
    }

    // MARK: - The first launch (SetupWindow.swift, CompanionCore/FirstRun.swift)

    private static var sharedFile: URL { FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(FirstRun.relativePath) }

    private func setUpFirstRun() {
        setup.phrase = { [weak self] in Wake.phrase(self?.wakeName) }
        setup.wakeOn = { [weak self] in self?.wakeOn ?? false }
        setup.setWake = { [weak self] on in
            self?.setWake(on: on)
            self?.shareChoice()
        }
        setup.done = { UserDefaults.standard.set(true, forKey: "setupDone") }
        setup.onlyMaya = { [weak self] in self?.onlyMaya ?? true }
        setup.setOnlyMaya = { [weak self] on in self?.setOnlyMaya(on) }
        setup.missing = { [weak self] in self?.missingNow() ?? [] }
        setup.accurate = { [weak self] in self?.accurateState() ?? ("Off", nil) }
        setup.accurateAct = { [weak self] in self?.setAccurateSpeech(true) }
        setup.avoid = { [weak self] in self?.orb.whereItShows }
        adoptShared()
        sharedTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            self?.adoptShared()
            self?.refreshVoiceAccess()
        }
        sharedTimer?.tolerance = 0.5
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.openSetupIfNeeded(tries: 6) }
    }

    /// The setup opens by itself on the first launch, and on any launch while something talking needs is missing
    /// (FirstRun.shouldOpen): at most once a launch, and never while the person is talking to her: then it looks again
    /// a little later (a few times, then not this launch).
    private func openSetupIfNeeded(tries: Int) {
        let env = ProcessInfo.processInfo.environment
        let demo = !(env["COMPANION_VOICE_DEMO"] ?? "").isEmpty || !(env["COMPANION_NOTES_DEMO"] ?? "").isEmpty
        let talking = voice.isListening || voice.isSpeaking || notes.isOn
        let done = UserDefaults.standard.bool(forKey: "setupDone")
        let missing = missingNow()
        if talking, tries > 1, FirstRun.shouldOpen(done: done, arguments: CommandLine.arguments, missing: missing, talking: false, openedThisLaunch: setup.opened, demo: demo) {
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.openSetupIfNeeded(tries: tries - 1) }
            return
        }
        guard FirstRun.shouldOpen(done: done, arguments: CommandLine.arguments, missing: missing, talking: talking, openedThisLaunch: setup.opened, demo: demo) else { return }
        setup.show()
    }

    /// The Companion's choice (the wake word, the helper's look), written for FriedLiver's setup to show (whole, 0600 in
    /// a 0700 folder).
    private func shareChoice() {
        guard case .builtIn(let name) = store.choice else { return }
        let at = (Date().timeIntervalSince1970 * 1000).rounded()
        let file = AppDelegate.sharedFile
        let fm = FileManager.default
        try? fm.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let part = file.appendingPathExtension("\(getpid()).part")
        // Her name always goes with it: a Companion from before she was the only one takes it as its wake word.
        guard fm.createFile(atPath: part.path, contents: FirstRun.encode(FirstRun.Shared(character: name, wake: wakeOn, at: at, by: "companion", name: wakeName)), attributes: [.posixPermissions: 0o600]),
              rename(part.path, file.path) == 0 else { return }
        UserDefaults.standard.set(at, forKey: "sharedSetupAt")
    }

    /// A newer choice from FriedLiver's setup: the wake word on or off and the helper's look; say what she listens for.
    /// The look never names her: she answers to Maya whatever it is.
    private func adoptShared() {
        guard let data = try? Data(contentsOf: AppDelegate.sharedFile),
              let shared = FirstRun.newer(FirstRun.parse(data), than: UserDefaults.standard.double(forKey: "sharedSetupAt")) else { return }
        UserDefaults.standard.set(shared.at, forKey: "sharedSetupAt")
        if let character { character.setCharacter(.builtIn(shared.character)) } else { store.choice = .builtIn(shared.character) }
        UserDefaults.standard.set(shared.wake, forKey: "wakeWord")
        wake.stop()
        listenForWake()
        if shared.wake { character?.say("\(Wake.listeningLine(wakeName)). Say it, then what you want; heard on this Mac only.", sticky: true) }
        setup.changed()
    }

    /// FriedLiver's own pages for app control, opened in the editor (its URI handler): the permission check and the history.
    private func appControlItem() -> NSMenuItem {
        let open = { (page: String) in
            if let url = URL(string: "friedliver://friedliver.friedliver-agents/\(page)") { NSWorkspace.shared.open(url) }
        }
        return submenu("App Control", symbol: "cursorarrow.click.2", help: "What agents may do in your apps", items: [
            action("Set Up Maya…", symbol: "person.crop.circle.badge.checkmark", help: "The wake word, the microphone, speech, the helper") { [weak self] in self?.setup.show() },
            action("Set Up App Control…", symbol: "lock.shield", help: "FriedLiver's setup: the agent, app control, its permissions and a try") { open("setup") },
            action("App Control History…", symbol: "clock.arrow.circlepath", help: "What agents did in your apps") { open("history") },
        ])
    }

    /// One click to mute or unmute, at the top of the menu.
    private func wakeMuteItem() -> NSMenuItem {
        let item = action("Mute the Microphone", symbol: wakeMuted ? "mic.slash" : "mic", help: "⌃⌥M from any app") { [weak self] in self?.toggleWakeMute() }
        item.state = wakeMuted ? .on : .off
        return item
    }

    // MARK: - Meeting notes

    private func notesItems() -> [NSMenuItem] {
        var items: [NSMenuItem] = []
        if notes.isOn {
            items.append(action("Stop Taking Notes  \(NotesClock.text(notes.elapsed))", symbol: "stop.circle", help: "The notes are made from what was heard") { [weak self] in self?.notes.stop() })
            items.append(action("Notes So Far", symbol: "doc.text") { [weak self] in self?.notes.soFar() })
        } else {
            items.append(action("Take Notes of a Call", symbol: "record.circle", help: "⌃⌥N · both sides, heard on this Mac") { [weak self] in self?.notes.toggle() })
        }
        let folder = notes.folder
        items.append(submenu("Meeting Notes", symbol: "folder", help: "Where notes are saved", items: [
            action("Save Notes in “\(folder.lastPathComponent)”…") { [weak self] in self?.chooseNotesFolder() },
            action("Open the Notes Folder") {
                try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                NSWorkspace.shared.open(folder)
            },
            .separator(),
            note("Heard on this Mac only; the audio is never kept"),
        ]))
        return items
    }

    private func chooseNotesFolder() {
        NSApp.activate(ignoringOtherApps: true)
        let panel = NSOpenPanel()
        panel.title = "Folder for meeting notes"
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.directoryURL = notes.folder
        if panel.runModal() == .OK, let url = panel.url { notes.folder = url }
    }

    /// "Notes ready": a card that opens the file.
    private func notesReady(_ title: String, _ file: URL) {
        if character?.isPlaced != true { character?.bringOut() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
            self?.cards.add(ClaudeEvent(kind: .done, project: title, session: "notes:" + file.path, text: file.lastPathComponent, full: file.path))
            self?.character?.holdStill = true
            self?.character?.hop()
        }
    }

    /// The menu-bar icon turns into a red dot while notes are taken.
    private func notesChanged() {
        let button = statusItem?.button
        if notes.isOn {
            button?.image = NSImage(systemSymbolName: "record.circle.fill", accessibilityDescription: "Companion is taking notes")?.withSymbolConfiguration(.init(paletteColors: [.systemRed]))
        } else {
            button?.image = NSImage(systemSymbolName: "figure.wave", accessibilityDescription: "Companion")
        }
        // Notes have the microphone; the wake word waits for them.
        listenForWake()
    }

    // MARK: - The menu bar

    func menuNeedsUpdate(_ menu: NSMenu) {
        shortcuts.refresh()
        menu.removeAllItems()
        menu.autoenablesItems = false
        // Maya first: her setup (what is still missing under it), the helper shown or not, and her place.
        let missing = FirstRun.missingLine(missingNow())
        menu.addItem(action("Set Up Maya…", symbol: missing == nil ? "person.crop.circle.badge.checkmark" : "exclamationmark.circle", help: missing ?? "The wake word, the microphone, speech, the helper") { [weak self] in self?.setup.show() })
        let helper = action(SetupWindowController.showHelper, symbol: "wrench.and.screwdriver", help: "A small character for the tools; Maya stays the orb at the top") { [weak self] in
            guard let self else { return }
            self.setOnlyMaya(!self.onlyMaya)
        }
        helper.state = onlyMaya ? .off : .on
        menu.addItem(helper)
        let back = action("Put Maya Back at the Top", symbol: "arrow.up.to.line", help: "Where she started, at the top centre") { [weak self] in self?.orb.toTop() }
        back.isEnabled = orb.placedByHand
        menu.addItem(back)
        menu.addItem(.separator())
        // In the order of a busy day: what talks to your agents first, then what it keeps for you, then itself.
        let notify = action("Claude Notifications", symbol: "bell.badge") { [weak self] in
            guard let self else { return }
            self.character?.say(self.claude.set(on: !self.claude.isOn), sticky: true)
        }
        notify.state = claude.isOn ? .on : .off
        setHelp(notify, "Replies arrive as notifications")
        menu.addItem(notify)
        menu.addItem(action("Talk to FriedLiver", symbol: "mic", help: voiceShortcut.map { "\($0.title) and speak" } ?? "Speak a request") { [weak self] in self?.voice.toggle() })
        menu.addItem(action(voice.running ? "Stop the Session" : "Start a Session", symbol: voice.running ? "stop.circle" : "waveform", help: "⌃⌥F from any app; again during a run stops it") { [weak self] in self?.voice.session() })
        menu.addItem(action("Switch Voice ⇄ Typing", symbol: "keyboard", help: "⌃⌥T · keeps what you have not sent") { [weak self] in self?.voice.switchMode() })
        notesItems().forEach(menu.addItem)
        menu.addItem(submenu("Notifications Clear After", symbol: "clock", help: "How long each one stays", items: cardLifeItems()))
        menu.addItem(action("Ask Apple Intelligence…", symbol: "brain.head.profile") { [weak self] in self?.askAppleAgent() })
        menu.addItem(action("Listen for Direction…", symbol: "mic.fill") { [weak self] in self?.askAppleAgent(listen: true) })
        let speakItem = action("Speak Replies", symbol: "waveform") { [weak self] in
            guard let self else { return }
            self.speaker.enabled.toggle()
        }
        speakItem.state = speaker.enabled ? .on : .off
        menu.addItem(speakItem)
        let continuousItem = action("Continuous Voice Chat", symbol: "mic.badge.plus") { [weak self] in
            guard let self else { return }
            self.speaker.continuousVoice.toggle()
            if !self.speaker.continuousVoice { self.voiceConversationActive = false }
        }
        continuousItem.state = speaker.continuousVoice ? .on : .off
        menu.addItem(continuousItem)
        var voices: [(String, VoiceSpeaker.Choice)] = [
            ("Jarvis (Personal Voice)", VoiceSpeaker.Choice.jarvis),
            ("Arun's Personal Voice", VoiceSpeaker.Choice.arun),
            ("System Voice (Daniel)", VoiceSpeaker.Choice.system),
        ]
        if MayaInstaller.supported { voices.append((mayaVoiceLabel(), VoiceSpeaker.Choice.maya)) }
        let voiceItems: [NSMenuItem] = voices.map { label, choice in
            let item = action(label) { [weak self] in
                guard let self else { return }
                self.speaker.choice = choice
                // Maya's voice is downloaded the first time she is picked; the Mac's voice speaks until it is here.
                if choice == .maya, !self.speaker.maya.ready { return self.prepareMaya(download: true) }
                self.speaker.speak("All systems nominal, sir. Ready when you are.")
            }
            item.state = speaker.choice == choice ? .on : .off
            if choice == .maya { mayaVoiceItem = item }
            return item
        }
        menu.addItem(submenu("Voice", symbol: "speaker.wave.2", help: "Pick Companion's speaking voice", items: voiceItems))
        menu.addItem(action("New Apple Intelligence Chat", symbol: "arrow.counterclockwise") { [weak self] in
            self?.voiceConversationActive = false
            self?.speaker.stop()
            self?.appleAgent.reset()
            self?.character?.say("Fresh chat ready")
        })
        menu.addItem(submenu("Prompt an App", symbol: "paperplane", help: "Send a prompt into an app", items: appsItems()))
        menu.addItem(submenu(agentsLabel, symbol: "person.2", help: "Your editor chats", items: agentItems()))
        menu.addItem(.separator())
        menu.addItem(submenu("Clipboard", symbol: "doc.on.clipboard", help: "Recent copies", items: clipboardItems()))
        menu.addItem(submenu(shelf.items.isEmpty ? "Shelf" : "Shelf (\(shelf.items.count))", symbol: "tray", help: "Hold files or text", items: shelfItems()))
        menu.addItem(submenu("Capture", symbol: "camera.viewfinder", help: "Screenshot or grab text", items: captureItems()))
        menu.addItem(submenu("Shortcuts", symbol: "bolt.fill", help: "Run a macOS Shortcut", items: shortcutItems()))
        menu.addItem(submenu("Recent Apps", symbol: "clock.arrow.circlepath", help: "Reopen a recent app", items: recentAppItems()))
        menu.addItem(.separator())
        menu.addItem(submenu(timerLabel, symbol: "timer", help: "Countdown with an alert", items: timerItems()))
        menu.addItem(submenu("Now Playing", symbol: "music.note", help: "Music controls", items: playingItems()))
        menu.addItem(.separator())
        menu.addItem(onlyMaya
            ? submenu("Maya", symbol: "waveform.circle", help: "Her wake word, her talk shortcut, app control", items: characterActions())
            : submenu("Helper", symbol: "person.crop.circle", help: "Its tools, how it behaves, and how it looks", items: characterActions() + characterItems()))
        menu.addItem(.separator())
        updateItems().forEach(menu.addItem)
        menu.addItem(action("Send Feedback…", symbol: "envelope", help: "A GitHub issue you read first") { [weak self] in self?.sendFeedback() })
        menu.addItem(action("Quit Companion", symbol: "power") { NSApp.terminate(nil) })
    }

    // MARK: - One Companion at a time

    /// Two copies running draw two characters and two bars, and an old copy left in Downloads is easily opened
    /// by mistake. Every other copy is settled with: now, and whenever one turns up.
    private func keepOne() {
        guard let id = Bundle.main.bundleIdentifier else { return } // run from the sources: nothing to tell apart
        let me = NSRunningApplication.current.processIdentifier
        func others() -> [NSRunningApplication] {
            NSRunningApplication.runningApplications(withBundleIdentifier: id).filter { $0.processIdentifier != me && !$0.isTerminated }
        }
        others().forEach(settle)
        // ponytail: looked for every few seconds. macOS does not announce the launch of an app with no Dock icon.
        let watch = Timer.scheduledTimer(withTimeInterval: 4, repeats: true) { [weak self] _ in
            others().forEach { self?.settle(with: $0) }
        }
        watch.tolerance = 2
    }

    /// The newer version stays; of two alike, the one opened last.
    private func settle(with other: NSRunningApplication) {
        func version(_ bundle: Bundle?) -> String { bundle?.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0" }
        let order = version(other.bundleURL.flatMap(Bundle.init(url:))).compare(version(.main), options: .numeric)
        // Which was opened last, from the launch dates: both copies then agree, even when they start together.
        let me = NSRunningApplication.current
        let mine = me.launchDate ?? .distantPast, theirs = other.launchDate ?? .distantPast
        let otherIsLater = theirs != mine ? theirs > mine : other.processIdentifier > me.processIdentifier
        if order == .orderedDescending || (order == .orderedSame && otherIsLater) {
            NSApp.terminate(nil)
        } else if !other.terminate() {
            other.forceTerminate()
        }
    }

    /// Send Feedback: the person reads what goes into the issue (version, system, the last actions by name only),
    /// then GitHub's own form opens with it; nothing is sent from here.
    private func sendFeedback() {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "development"
        #if arch(arm64)
        let arch = "arm64"
        #else
        let arch = "x86_64"
        #endif
        let issue = Feedback.issueURL(product: "FriedLiver Companion", version: version, os: "macOS \(ProcessInfo.processInfo.operatingSystemVersionString)", arch: arch, actions: recent.items)
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "Send Feedback"
        alert.informativeText = "This is all that goes into the issue. Nothing is sent until you submit it on GitHub.\n\n\(issue.body)"
        alert.addButton(withTitle: "Open GitHub Issue")
        alert.addButton(withTitle: "Cancel")
        if alert.runModal() == .alertFirstButtonReturn { NSWorkspace.shared.open(issue.url) }
    }

    /// What the character itself does and how it behaves: the top of its own list, above the characters to choose from.
    private func characterActions() -> [NSMenuItem] {
        // The helper hidden: nothing to move or show; what is left is how she is called.
        if onlyMaya { return [voiceShortcutItem(), wakeItem(), wakeMuteItem(), appControlItem()] }
        var items: [NSMenuItem] = []
        if character?.hasMove == true {
            let move = action("Do Its Move", symbol: "sparkles", help: "Play its move") { [weak self] in self?.character?.showMove() }
            if hotKey != nil { move.keyEquivalent = " "; move.keyEquivalentModifierMask = [.command, .shift] } // shows ⇧⌘Space; the Carbon key does the work
            items.append(move)
        }
        // Shows a characters folder supplies (window.SHOWS), by the titles it gives them: none, nothing here.
        for show in stage.shows where character?.performing != true && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { // not over a move that is playing; with Reduce Motion a show plays nothing
            items.append(action(show.title, symbol: "sparkles.tv", help: "Play this show") { [weak self] in
                guard let self else { return }
                self.stage.show(show.name, cast: self.store.stageCast(self.stage.moves), on: self.character?.whereItShows.screen ?? NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)) // on the character's screen
            })
        }
        if character?.isPlaced == true {
            items.append(action("Use Its Power", symbol: "wand.and.stars", help: "Trigger its power") { [weak self] in self?.character?.usePower() })
            items.append(action("Tuck Away at the Bottom", symbol: "arrow.down.to.line", help: "Back to the edge") { [weak self] in self?.character?.tuckAway() })
        } else {
            items.append(action("Bring Out", symbol: "arrow.up.to.line", help: "Bring it out") { [weak self] in self?.character?.bringOut() })
        }
        return items + [.separator()] + behaviourItems() + [voiceShortcutItem(), wakeItem(), wakeMuteItem(), appControlItem(), .separator()]
    }

    /// How it behaves, as two ticks.
    private func behaviourItems() -> [NSMenuItem] {
        let chatter = action("Reactions", help: "Nods and greetings") { [weak self] in
            guard let self else { return }
            UserDefaults.standard.set(self.reactions, forKey: "quiet") // flips it
        }
        chatter.state = reactions ? .on : .off
        let wander = action("Wander About", help: "Strolls when idle") { [weak self] in
            guard let self else { return }
            UserDefaults.standard.set(self.wanders, forKey: "stay") // flips it
            self.character?.wanders = self.wanders
        }
        wander.state = wanders ? .on : .off
        return [chatter, wander]
    }

    /// How long a notification stays before it clears itself: 5 or 10 seconds.
    private var cardSeconds: Double {
        let saved = UserDefaults.standard.double(forKey: "cardSeconds")
        return saved == 0 ? 5 : saved
    }

    private func cardLifeItems() -> [NSMenuItem] {
        [5.0, 10.0].map { secs in
            let item = action("\(Int(secs)) seconds") { [weak self] in
                UserDefaults.standard.set(secs, forKey: "cardSeconds")
                self?.cards.life = secs
            }
            item.state = cardSeconds == secs ? .on : .off
            return item
        }
    }


    // MARK: - Alive: it reacts, holds things, keeps time, names the song, and reads the screen

    /// Whether it nods at a copy, names a song and says hello. Timers and the battery always speak.
    private var reactions: Bool { !UserDefaults.standard.bool(forKey: "quiet") }
    /// Whether it strolls along the floor when left alone.
    private var wanders: Bool { !UserDefaults.standard.bool(forKey: "stay") }
    /// True while the character is out only because a notification summoned it, so it tucks back once they clear.
    private var broughtOutForCard = false

    // The apps it is connected to: a prompt typed here goes into the window you pick

    private func appsItems() -> [NSMenuItem] {
        var items: [NSMenuItem] = []
        for connection in reacher.connections.all {
            let open = reacher.isOpen(connection.bundleID)
            let windows = open ? reacher.windows(of: connection.bundleID) : []
            var sub: [NSMenuItem] = []
            if !open {
                sub.append(note("Not open"))
            } else if windows.isEmpty {
                sub.append(action("Prompt Its Front Window…", symbol: "paperplane") { [weak self] in self?.prompt(connection, preferred: nil) })
            } else {
                for (window, label) in zip(windows, Reach.labels(for: windows)) {
                    let entry = action(label, symbol: "macwindow") { [weak self] in self?.prompt(connection, preferred: window.index) }
                    entry.toolTip = "Type a prompt for this window"
                    sub.append(entry)
                    let show = action("Bring Forward") { [weak self] in self?.reacher.bringForward(connection.bundleID, window: window.index) }
                    show.indentationLevel = 1
                    show.isAlternate = false
                    sub.append(show)
                }
                if windows.count > 1 {
                    sub.append(.separator())
                    sub.append(action("Prompt All \(windows.count) Windows…", symbol: "paperplane.fill") { [weak self] in self?.prompt(connection, preferred: nil, all: true) })
                }
            }
            sub.append(.separator())
            sub.append(submenu("After Pasting, Press", symbol: "return", items: Connection.Submit.allCases.map { choice in
                let entry = action(choice.label) { [weak self] in self?.reacher.update(connection.bundleID) { $0.submit = choice } }
                entry.state = connection.submit == choice ? .on : .off
                return entry
            }))
            sub.append(action(connection.focusKeys.isEmpty ? "Shortcut to Its Prompt Box…" : "Shortcut to Its Prompt Box: \(connection.focusKeys)…") { [weak self] in self?.askFocusKeys(connection) })
            sub.append(action("Disconnect") { [weak self] in self?.reacher.disconnect(connection.bundleID) })
            let item = submenu(windows.count > 1 ? "\(connection.name)  (\(windows.count) windows)" : connection.name, symbol: open ? "app.badge.checkmark" : "app", items: sub)
            if let app = NSRunningApplication.runningApplications(withBundleIdentifier: connection.bundleID).first, let icon = app.icon {
                icon.size = NSSize(width: 16, height: 16)
                item.image = icon
            }
            items.append(item)
        }
        if reacher.connections.all.isEmpty {
            items.append(note("Connect an app, then type prompts into it from here"))
        }
        items.append(.separator())
        let candidates = reacher.connectable()
        items.append(submenu("Connect an Open App", symbol: "plus.circle", items: candidates.isEmpty ? [note("No other apps are open")] : candidates.map { app in
            let entry = action(app.localizedName ?? app.bundleIdentifier ?? "App") { [weak self] in
                guard let self else { return }
                self.reacher.connect(app)
                // The permission is asked for here, when you connect something, not out of the blue.
                if !self.reacher.allowed(ask: true) {
                    self.character?.say("Allow Companion under Accessibility in System Settings, so I can reach \(app.localizedName ?? "it")", sticky: true)
                } else {
                    self.character?.say("Connected to \(app.localizedName ?? "it")", hop: true)
                }
            }
            if let icon = app.icon {
                icon.size = NSSize(width: 16, height: 16)
                entry.image = icon
            }
            return entry
        }))
        return items
    }

    private func prompt(_ connection: Connection, preferred: Int?, all: Bool = false) {
        guard reacher.allowed(ask: true) else {
            character?.say("Allow Companion under Accessibility in System Settings first", sticky: true)
            return
        }
        if character?.isPlaced != true { character?.bringOut() }
        // Asked again now: a window may have opened or closed since the list was drawn.
        let windows = reacher.windows(of: connection.bundleID)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
            guard let self, let place = self.character?.whereItShows else { return }
            self.promptBox.open(for: connection, windows: all ? windows : windows, preferred: preferred, over: place.frame, on: place.screen) { [weak self] text, targets in
                guard let self else { return }
                self.reacher.send(text, to: connection.bundleID, windows: all && targets.count == 1 ? windows.map { Optional($0.index) } : targets, willPaste: { [weak self] in self?.clipboard.overlook() }, done: { [weak self] reached in
                    self?.clipboard.overlook()
                    let line = reached == 0 ? "\(connection.name) is not open" : (reached == 1 ? "Sent to \(connection.name)" : "Sent to \(reached) windows of \(connection.name)")
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self?.character?.say(line, hop: reached > 0) }
                })
            }
        }
    }

    private func askAppleAgent(listen: Bool = false) {
        if listen { speaker.stop() }
        voiceConversationActive = listen && speaker.continuousVoice
        let wasPlaced = character?.isPlaced == true
        if !wasPlaced { character?.bringOut() }
        DispatchQueue.main.asyncAfter(deadline: .now() + (wasPlaced ? 0 : 0.35)) { [weak self] in
            guard let self, let place = self.character?.whereItShows else { return }
            if listen { self.character?.say("Listening…", sticky: true) }
            self.promptBox.openLocal(
                over: place.frame,
                on: place.screen,
                listenNow: listen,
                onError: { [weak self] err in
                    self?.voiceConversationActive = false
                    self?.character?.say(err, sticky: true)
                },
                onCancel: { [weak self] in
                    self?.voiceConversationActive = false
                }
            ) { [weak self] text in
                guard let self else { return }
                let lower = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                if listen, ["stop", "stop listening", "bye", "goodbye", "never mind", "cancel", "that's all"].contains(lower) {
                    self.voiceConversationActive = false
                    self.character?.say("Standing by.")
                    return
                }
                self.character?.say("Thinking…", sticky: true)
                self.appleAgent.ask(text) { [weak self] reply in
                    guard let self else { return }
                    self.character?.say(reply, sticky: true, hop: true) {
                        let pb = NSPasteboard.general
                        pb.clearContents()
                        pb.setString(reply, forType: .string)
                    }
                    self.speaker.speak(reply) { [weak self] in
                        guard let self, self.voiceConversationActive else { return }
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
                            guard let self, self.voiceConversationActive else { return }
                            self.askAppleAgent(listen: true)
                        }
                    }
                }
            }
        }
    }

    private func askFocusKeys(_ connection: Connection) {
        let alert = NSAlert()
        alert.messageText = "Shortcut to \(connection.name)'s prompt box"
        alert.informativeText = "If \(connection.name) needs a shortcut pressed before you can type a prompt, write it here, like cmd+l or cmd+shift+i. Leave it empty if its prompt box is ready when the window comes forward."
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 240, height: 24))
        field.stringValue = connection.focusKeys
        field.placeholderString = "cmd+l"
        alert.accessoryView = field
        alert.addButton(withTitle: "Save")
        alert.addButton(withTitle: "Cancel")
        NSApp.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let keys = field.stringValue.trimmingCharacters(in: .whitespaces)
        guard keys.isEmpty || KeyCombo.parse(keys) != nil else {
            character?.say("I could not read “\(keys)” as a shortcut", sticky: true)
            return
        }
        reacher.update(connection.bundleID) { $0.focusKeys = keys }
    }

    // The editor's agents

    private var agentsLabel: String {
        agents.waiting > 0 ? "Agents (\(agents.waiting) waiting)" : "Agents"
    }

    private func agentItems() -> [NSMenuItem] {
        let open = action("Open FriedLiver", symbol: "arrow.up.forward.app") { AgentsWatcher.openEditor() }
        guard !agents.chats.isEmpty else { return [note("No chats running in FriedLiver"), open] }
        let order = ["needs-you": 0, "error": 1, "working": 2, "done": 3]
        let items = agents.chats.sorted { (order[$0.status] ?? 9) < (order[$1.status] ?? 9) }.prefix(15).map { chat in
            action("\(chat.mark)  ·  \(chat.agent): \(ClipboardHistory.label(for: chat.ask.isEmpty ? chat.title : chat.ask, max: 44))") { AgentsWatcher.openEditor() }
        }
        return items + [.separator(), open]
    }

    private func agentNews(_ news: AgentFeed.News) {
        switch news.kind {
        case "needs-you":
            if character?.isPlaced != true { character?.bringOut() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
                self?.character?.say("\(news.text) — click to go there", sticky: true, hop: true) { AgentsWatcher.openEditor() }
            }
        case "error":
            character?.say(news.text) { AgentsWatcher.openEditor() }
        default:
            if reactions { character?.say(news.text, hop: true) { AgentsWatcher.openEditor() } }
            // The orb acknowledges a task that finished ("Claude finished: …") a moment once she is idle.
            if news.kind == "done" { orb.acknowledge(news.text) }
        }
    }

    private func comeAlive() {
        shelf.prune { FileManager.default.fileExists(atPath: $0) }
        clipboard.onCopy = { [weak self] picture in
            // A run of copies gets one nod, not ten.
            guard let self, self.reactions, Date().timeIntervalSince(self.lastNod) > 4 else { return }
            self.lastNod = Date()
            self.character?.say(picture ? "Got the picture" : "Got it", hop: true)
        }
        character?.wanders = wanders
        agents.onNews = { [weak self] news in self?.agentNews(news) }
        agents.start()
        // Claude Code's answers arrive as notifications; a reply typed on one goes to that project's window.
        cards.anchor = { [weak self] in
            // Over its head, and over its bar of buttons when that is up. Helper hidden: at the top right.
            guard let character = self?.character, !character.hidden else { return nil }
            var at = character.whereItShows
            if character.barShowing { at.frame.size.height += 46 }
            return at
        }
        character?.moved = { [weak self] in
            self?.cards.follow()
            self?.voice.follow()
            self?.notes.follow()
        }
        character?.placedByHand = { [weak self] in self?.broughtOutForCard = false } // put somewhere on purpose: it stays when the cards clear
        cards.life = cardSeconds
        claude.onEvent = { [weak self] event in
            guard let self else { return }
            // Out it comes, so the notification stands on its head and not on a head half below the screen.
            let wasOut = self.character?.isPlaced == true
            if !wasOut { self.character?.bringOut(); self.broughtOutForCard = true }
            DispatchQueue.main.asyncAfter(deadline: .now() + (wasOut ? 0 : 0.35)) {
                self.cards.add(event)
                self.character?.holdStill = true
                self.character?.hop()
            }
        }
        // When the last card clears, tuck back to peeking if it only came out to show one.
        cards.onEmpty = { [weak self] in
            guard let self else { return }
            self.character?.holdStill = false
            if self.broughtOutForCard { self.character?.tuckAway(); self.broughtOutForCard = false }
        }
        claude.start()
        cards.onShow = { [weak self] event in
            if event.session.hasPrefix("notes:") {
                NSWorkspace.shared.open(URL(fileURLWithPath: String(event.session.dropFirst(6))))
                return
            }
            guard let self, self.reacher.allowed(ask: true), let found = self.reacher.window(showing: event.project), let id = found.app.bundleIdentifier else {
                self?.character?.say("I could not find a window for \(event.project)")
                return
            }
            self.reacher.bringForward(id, window: found.index)
        }
        cards.onReply = { [weak self] event, text, done in
            guard let self else { return }
            guard self.reacher.allowed(ask: true) else { done("Allow Companion under Accessibility in System Settings, then reply again"); return }
            guard let found = self.reacher.window(showing: event.project), let id = found.app.bundleIdentifier, let prompt = Reach.prompt(text) else {
                done("I could not find a window for \(event.project)")
                return
            }
            self.reacher.connect(found.app) // replying is your word to reach into that app
            self.reacher.send(prompt, to: id, windows: [found.index], willPaste: { [weak self] in self?.clipboard.overlook() }, done: { [weak self] reached in
                self?.clipboard.overlook()
                done(reached > 0 ? nil : "I could not reach \(event.project)'s window")
            })
        }
        awayTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.character?.asleep = Away.now }
        battery.onLine = { [weak self] line in self?.character?.say(line, sticky: true, hop: true) }
        battery.start()
        countdown.onDone = { [weak self] minutes in
            guard let self else { return }
            if self.character?.isPlaced != true { self.character?.bringOut() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                self.character?.say("Time's up — \(Countdown.label(minutes: minutes))", sticky: true, hop: true)
                self.character?.usePower()
            }
        }
        playing.onChange = { [weak self] track in
            guard let self, self.reactions else { return }
            self.character?.say("♪ \(ClipboardHistory.label(for: track.line, max: 60))")
        }
        playing.onState = { [weak self] isPlaying in self?.character?.dancing = isPlaying }
        playing.youTube = UserDefaults.standard.bool(forKey: "youTube")
        if UserDefaults.standard.bool(forKey: "nowPlaying") { playing.start() }
    }

    // The shelf

    private func takeDrop(_ files: [URL], _ text: String?) {
        var added = shelf.add(files: files.map(\.path))
        if files.isEmpty, let text, shelf.add(text: text) { added += 1 }
        guard added > 0 else { return }
        saveShelf()
        character?.say(shelf.items.count == 1 ? "Holding it" : "Holding \(shelf.items.count) things", hop: true)
        if reactions { character?.usePower() }
        // After the hop, so the shelf opens beside where it stands.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in self?.showShelf() }
    }

    private func saveShelf() {
        UserDefaults.standard.set(shelf.files, forKey: "shelf")
    }

    private func showShelf() {
        shelf.prune { FileManager.default.fileExists(atPath: $0) }
        character?.showShelf(shelf.items, copy: { [weak self] text in
            self?.clipboard.copyBack(text)
            self?.character?.say("Copied")
        }, remove: { [weak self] id in
            self?.shelf.remove(id)
            self?.saveShelf()
            self?.showShelf()
        })
    }

    /// The toolbar's shelf button: shows the shelf beside the character, or puts it away.
    private func shelfButton(_ view: NSView) {
        if shelf.items.isEmpty {
            open([note("Drop files or text on the character"), note("A few now, a few later — then drag them all out")], under: view)
        } else if character?.shelfShowing == true {
            character?.hideShelf()
        } else {
            showShelf()
        }
    }

    private func shelfItems() -> [NSMenuItem] {
        guard !shelf.items.isEmpty else { return [note("Drop files or text on the character"), note("A few now, a few later — then drag them all out")] }
        var items: [NSMenuItem] = shelf.items.map { item in
            switch item.kind {
            case .file(let path):
                let entry = action(item.name) { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)]) }
                let icon = NSWorkspace.shared.icon(forFile: path)
                icon.size = NSSize(width: 16, height: 16)
                entry.image = icon
                entry.toolTip = path
                return entry
            case .text(let text):
                return action("“\(item.name)”") { [weak self] in self?.clipboard.copyBack(text) }
            }
        }
        items.append(.separator())
        items.append(action("Show Beside the Character") { [weak self] in
            if self?.character?.isPlaced != true { self?.character?.bringOut() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self?.showShelf() }
        })
        items.append(action("Clear Shelf") { [weak self] in
            self?.shelf.clear()
            self?.saveShelf()
            self?.character?.hideShelf()
        })
        return items
    }

    // Capture

    private func captureItems() -> [NSMenuItem] {
        [
            action("Capture a Region", symbol: "camera.viewfinder") { [weak self] in self?.capture(text: false) },
            action("Copy Text from the Screen", symbol: "text.viewfinder") { [weak self] in self?.capture(text: true) },
        ]
    }

    private func capture(text wanted: Bool) {
        // The lists close first, so they are not in the picture.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            ScreenCapture.region { png in
                guard let self, let png else { return } // Escape, or no permission yet: macOS has said so itself
                guard wanted else {
                    self.clipboard.copyBack(picture: png)
                    self.character?.say("Picture copied", hop: true)
                    return
                }
                self.character?.say("Reading…")
                ScreenCapture.text(in: png) { text in
                    guard !text.isEmpty else { self.character?.say("No text there that I can read"); return }
                    self.clipboard.copyBack(text)
                    self.character?.say("Copied: \(ClipboardHistory.label(for: text, max: 48))", hop: true)
                }
            }
        }
    }

    // Timers

    private var timerLabel: String {
        countdown.remaining.map { "Timer  \(Countdown.remaining($0))" } ?? "Timer"
    }

    private func timerItems() -> [NSMenuItem] {
        var items: [NSMenuItem] = []
        if let left = countdown.remaining {
            items.append(note("\(Countdown.remaining(left)) left of \(Countdown.label(minutes: countdown.minutes))"))
            items.append(action("Cancel Timer") { [weak self] in
                self?.countdown.cancel()
                self?.character?.say("Timer cancelled")
            })
            items.append(.separator())
        }
        items += Countdown.presets.map { minutes in
            action(Countdown.label(minutes: minutes)) { [weak self] in
                self?.countdown.start(minutes: minutes)
                self?.character?.say("\(Countdown.label(minutes: minutes)), starting now", hop: true)
            }
        }
        return items
    }

    // Now playing

    /// The first time you open Now Playing it starts asking the players, and keeps doing so after a restart:
    /// macOS asks whether Companion may control Spotify or Music, and that should follow something you did.
    private func startPlaying() {
        UserDefaults.standard.set(true, forKey: "nowPlaying")
        playing.start()
    }

    private func playingItems() -> [NSMenuItem] {
        guard UserDefaults.standard.bool(forKey: "nowPlaying") else {
            return [action("Show What Is Playing") { [weak self] in self?.startPlaying() }, note("Spotify, Music and YouTube; macOS asks once for each")]
        }
        var items: [NSMenuItem] = [note("Nothing is playing")]
        if let track = playing.track {
            items = [
                note(ClipboardHistory.label(for: track.line, max: 60)),
                .separator(),
                action(track.playing ? "Pause" : "Play", symbol: track.playing ? "pause.fill" : "play.fill") { [weak self] in self?.playing.send("playpause") },
                action("Next", symbol: "forward.fill") { [weak self] in self?.playing.send("next track") },
                action("Previous", symbol: "backward.fill") { [weak self] in self?.playing.send("previous track") },
            ]
        }
        items.append(.separator())
        if playing.youTube {
            items.append(action("Search and Play…", symbol: "magnifyingglass") { [weak self] in self?.askSong() })
        }
        let tube = action("YouTube in Chrome") { [weak self] in
            guard let self else { return }
            self.playing.youTube.toggle()
            UserDefaults.standard.set(self.playing.youTube, forKey: "youTube")
            self.playing.refresh()
        }
        tube.state = playing.youTube ? .on : .off
        setHelp(tube, "YouTube and YouTube Music tabs")
        items.append(tube)
        if playing.chromeNeedsJS { items.append(note(AppDelegate.chromeHint)) }
        return items
    }

    private static let chromeHint = "In Chrome: View › Developer › Allow JavaScript from Apple Events"

    /// Asks for a song or video, then plays the first result on YouTube or YouTube Music.
    private func askSong() {
        let alert = NSAlert()
        alert.messageText = "Search and play"
        alert.informativeText = "The first result plays in Chrome."
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        field.placeholderString = "A song, artist or video"
        alert.accessoryView = field
        alert.addButton(withTitle: "YouTube")
        alert.addButton(withTitle: "YouTube Music")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        NSApp.activate(ignoringOtherApps: true)
        let choice = alert.runModal()
        let words = field.stringValue.trimmingCharacters(in: .whitespaces)
        guard choice != .alertThirdButtonReturn, !words.isEmpty else { return }
        playing.searchAndPlay(words, music: choice == .alertSecondButtonReturn) { [weak self] in
            self?.character?.say(AppDelegate.chromeHint, sticky: true)
        }
    }

    // MARK: - What the lists hold

    private func shortcutItems() -> [NSMenuItem] {
        let names = shortcuts.names
        guard !names.isEmpty else { return [note(shortcuts.loaded ? "No shortcuts in the Shortcuts app" : "Reading your shortcuts…")] }
        return names.map { name in action(name) { [weak self] in self?.shortcuts.run(name) } }
    }

    private func clipboardItems() -> [NSMenuItem] {
        let texts = clipboard.history.items
        let pictures = clipboard.pictures.items
        guard !texts.isEmpty || !pictures.isEmpty else { return [note("Nothing copied yet"), note("Kept in memory only, until you quit")] }
        var items: [NSMenuItem] = pictures.map { picture in
            let still = clipboard.still(of: picture)
            let item = action("Picture  \(still?.size ?? "")") { [weak self] in self?.clipboard.copyBack(picture: picture) }
            item.image = still?.image
            return item
        }
        if !pictures.isEmpty, !texts.isEmpty { items.append(.separator()) }
        items += texts.map { text in
            let item = action(ClipboardHistory.label(for: text)) { [weak self] in self?.clipboard.copyBack(text) }
            item.toolTip = String(text.prefix(600))
            return item
        }
        items.append(.separator())
        items.append(action("Clear History") { [weak self] in self?.clipboard.clear() })
        return items
    }

    private func recentAppItems() -> [NSMenuItem] {
        let recent = apps.recent.items
        guard !recent.isEmpty else { return [note("Apps you switch to show here")] }
        return recent.map { app in
            let item = action(app.name) {
                NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: app.path), configuration: NSWorkspace.OpenConfiguration())
            }
            let icon = NSWorkspace.shared.icon(forFile: app.path)
            icon.size = NSSize(width: 16, height: 16)
            item.image = icon
            return item
        }
    }

    /// The helper's looks as pictures: the eight that come with it, then yours, a set to each folder. A look only: she is Maya.
    private func characterItems() -> [NSMenuItem] {
        let current = store.choice
        var sets = [(title: "Comes with Companion", tiles: Cast.names.map { name in
            PickerTile(name: name.capitalized, image: store.still(ofBuiltIn: name), chosen: current == .builtIn(name)) { [weak self] in
                self?.character?.setCharacter(.builtIn(name))
            }
        })]
        let own = store.own().filter { !$0.isRun || current == .file($0.file) }
        for (group, characters) in Dictionary(grouping: own, by: \.group).sorted(by: { $0.key < $1.key }) {
            sets.append((title: group.isEmpty ? "Yours" : CharacterLibrary.displayName(ofFile: group), tiles: characters.map { character in
                PickerTile(name: character.name, image: store.still(of: character), chosen: current == .file(character.file)) { [weak self] in
                    self?.character?.setCharacter(.file(character.file))
                }
            }))
        }
        var items: [NSMenuItem] = []
        for set in sets {
            items.append(note("Look: \(set.title)"))
            let pictures = NSMenuItem()
            pictures.view = CharacterPicker(set.tiles)
            items.append(pictures)
        }
        if own.isEmpty { items.append(note("None of your own yet")) }
        items.append(.separator())
        items.append(action("Choose Characters Folder…") { [weak self] in
            guard let self, self.store.chooseFolder() else { return }
            self.character?.loadPicture()
            self.stage.load(self.store.moves())
        })
        items.append(action("Open Characters Folder") { [weak self] in
            guard let self else { return }
            NSWorkspace.shared.open(self.store.chosenFolder ?? self.store.editorFolder ?? self.store.ownFolder)
        })
        return items
    }

    private func updateItems() -> [NSMenuItem] {
        var items: [NSMenuItem] = []
        if let update = updater.available {
            items.append(action("Update to \(update.version) and Restart", symbol: "arrow.down.circle") { [weak self] in self?.updater.install() })
            items.append(action("What's New") { NSWorkspace.shared.open(update.page) })
        } else {
            items.append(action("Check for Updates") { [weak self] in self?.updater.check(userAsked: true) })
        }
        items.append(note(updater.status ?? "Version \(updater.current)"))
        items.append(.separator())
        return items
    }

    // MARK: - Menu pieces

    private func submenu(_ title: String, symbol: String, help: String? = nil, items: [NSMenuItem]) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
        setHelp(item, help)
        let sub = NSMenu(title: title)
        sub.autoenablesItems = false
        items.forEach(sub.addItem)
        item.submenu = sub
        return item
    }

    private func action(_ title: String, symbol: String? = nil, help: String? = nil, _ run: @escaping () -> Void) -> NSMenuItem {
        let item = ClosureMenuItem(title: title, run: run)
        if let symbol { item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
        setHelp(item, help)
        return item
    }

    /// The option's help: a grey second line under it (menu tooltips do not show, least of all on a submenu).
    private func setHelp(_ item: NSMenuItem, _ help: String?) {
        guard let help else { return }
        item.toolTip = help
        if #available(macOS 14.4, *) { item.subtitle = help }
    }

    private func note(_ title: String) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.isEnabled = false
        return item
    }
}

/// A menu item that runs a closure: the lists are rebuilt every time they open, so each item carries its own action.
final class ClosureMenuItem: NSMenuItem {
    private let run: () -> Void

    init(title: String, run: @escaping () -> Void) {
        self.run = run
        super.init(title: title, action: #selector(fire), keyEquivalent: "")
        target = self
    }

    @available(*, unavailable)
    required init(coder: NSCoder) {
        fatalError("not used")
    }

    @objc private func fire() {
        run()
    }
}
