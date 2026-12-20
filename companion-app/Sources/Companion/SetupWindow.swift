import AppKit
import AVFoundation
import CompanionCore
import Speech

/// Setting up Maya (CompanionCore/FirstRun.swift): Only Maya (the orb at the top, no character; on unless turned off),
/// a character only when that is off (its name is then the wake word), the wake word (Maya's name while only she
/// shows), and what talking needs: the microphone and speech recognition, each with its live state (asked again every
/// second while the window shows, so a switch turned on in System Settings ticks here by itself) and a button (ask
/// macOS the first time, the exact pane once refused), and Accurate Speech with its download. Then FriedLiver's own
/// setup, for the agent, app control and a try. It opens by itself on the first launch and whenever something talking
/// needs is missing (FirstRun.shouldOpen); the menu bar's first item, Set Up Maya…, opens it any time.
final class SetupWindowController: NSObject, NSWindowDelegate {
    /// The built-in characters as tiles (the chosen one marked).
    var tiles: () -> [PickerTile] = { [] }
    var phrase: () -> String = { "Hey FriedLiver" }
    var wakeOn: () -> Bool = { false }
    var setWake: (Bool) -> Void = { _ in }
    var done: () -> Void = {}
    /// Only Maya (Hide the Character), and turning it on or off.
    var onlyMaya: () -> Bool = { true }
    var setOnlyMaya: (Bool) -> Void = { _ in }
    /// What talking needs that is missing now (FirstRun.missing).
    var missing: () -> [FirstRun.Need] = { [] }
    /// Accurate Speech: its state in words, and the button's title when there is something to do (else nil).
    var accurate: () -> (words: String, button: String?) = { ("Off", nil) }
    var accurateAct: () -> Void = {}
    /// The orb's panel and its screen: the window opens on that screen, clear of the orb (Orb.setupOrigin).
    var avoid: () -> (frame: NSRect, screen: NSRect)? = { nil }

    private var window: NSWindow?
    private var timer: Timer?
    private let pickerHolder = NSStackView()
    private let intro = NSTextField(wrappingLabelWithString: "")
    private let wakeBox = NSButton(checkboxWithTitle: "", target: nil, action: nil)
    private let micRow = AccessRow(name: "Microphone", why: "To hear what you say. Optional: typing works without it.")
    private let speechRow = AccessRow(name: "Speech Recognition", why: "Turns what you say into text, on this Mac only.")
    private let accurateRow = AccessRow(name: "Accurate Speech", why: "whisper.cpp on this Mac hears requests better. Downloads an 82 MB model once.")
    private let onlyBox = NSButton(checkboxWithTitle: "Only Maya (Hide the Character)", target: nil, action: nil)
    /// What is still missing, in orange; hidden when nothing is.
    private let needs = NSTextField(wrappingLabelWithString: "")

    static func microphone() -> FirstRun.Access {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: return .granted
        case .denied: return .denied
        case .restricted: return .restricted
        case .notDetermined: return .notAsked
        @unknown default: return .notAsked
        }
    }

    static func speech() -> FirstRun.Access {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: return .granted
        case .denied: return .denied
        case .restricted: return .restricted
        case .notDetermined: return .notAsked
        @unknown default: return .notAsked
        }
    }

    var isShown: Bool { window?.isVisible == true }
    /// It has been shown since the app started (it opens by itself at most once a launch).
    private(set) var opened = false

    func show() {
        if window == nil { build() }
        opened = true
        refresh()
        NSApp.activate(ignoringOtherApps: true)
        // Centred on the screen, but never under the orb, whose chip would cover its heading.
        if let w = window {
            let orb = avoid()
            let screen = orb?.screen ?? (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
            w.setFrameOrigin(Orb.setupOrigin(size: w.frame.size, visible: screen, orb: orb?.frame))
        }
        window?.makeKeyAndOrderFront(nil)
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.refreshAccess() }
    }

    /// Something changed elsewhere (a character chosen in FriedLiver's setup): redraw if showing.
    func changed() {
        if isShown { refresh() }
    }

    private func build() {
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 560, height: 720), styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        w.title = "Set Up Maya"
        w.isReleasedWhenClosed = false
        w.delegate = self

        let title = NSTextField(labelWithString: "Set up Maya")
        title.font = .systemFont(ofSize: 18, weight: .semibold)
        intro.textColor = .secondaryLabelColor
        intro.preferredMaxLayoutWidth = 500

        pickerHolder.orientation = .vertical
        needs.textColor = .systemOrange
        needs.font = .systemFont(ofSize: 12, weight: .medium)
        needs.preferredMaxLayoutWidth = 500
        onlyBox.target = self
        onlyBox.action = #selector(onlyToggled)
        let onlyNote = NSTextField(wrappingLabelWithString: "Maya is the button at the top of the screen: click it to talk, the square to stop; hover it to type. What the character would say shows under her. Off: a character on your desktop, its name the wake word.")
        onlyNote.textColor = .secondaryLabelColor
        onlyNote.font = .systemFont(ofSize: 11)
        onlyNote.preferredMaxLayoutWidth = 500

        wakeBox.target = self
        wakeBox.action = #selector(wakeToggled)
        let wakeNote = NSTextField(wrappingLabelWithString: "Heard on this Mac only; the audio is never kept. ⌃⌥M mutes it from any app.")
        wakeNote.textColor = .secondaryLabelColor
        wakeNote.font = .systemFont(ofSize: 11)
        wakeNote.preferredMaxLayoutWidth = 500

        micRow.act = { [weak self] in self?.handle(SetupWindowController.microphone(), pane: FirstRun.microphonePane) { done in AVCaptureDevice.requestAccess(for: .audio) { _ in done() } } }
        speechRow.act = { [weak self] in self?.handle(SetupWindowController.speech(), pane: FirstRun.speechPane) { done in SFSpeechRecognizer.requestAuthorization { _ in done() } } }
        accurateRow.act = { [weak self] in
            self?.accurateAct()
            self?.refreshAccess()
        }
        let automation = NSTextField(wrappingLabelWithString: "Automation is only for Now Playing (Spotify, Music): macOS asks the first time you use it.")
        automation.textColor = .secondaryLabelColor
        automation.font = .systemFont(ofSize: 11)
        automation.preferredMaxLayoutWidth = 500

        let then = NSTextField(wrappingLabelWithString: "Then FriedLiver’s own setup picks the agent your requests go to (you sign in to it yourself), how much it does in your apps before asking, its permissions, and a quick try.")
        then.textColor = .secondaryLabelColor
        then.preferredMaxLayoutWidth = 500

        let editor = SetupButton(title: "Open FriedLiver's setup") { if let url = URL(string: FirstRun.editorSetup) { NSWorkspace.shared.open(url) } }
        let finish = SetupButton(title: "Done") { [weak self] in
            self?.done()
            self?.window?.close()
        }
        finish.keyEquivalent = "\r"
        let buttons = NSStackView(views: [NSView(), editor, finish])
        buttons.orientation = .horizontal
        buttons.distribution = .gravityAreas

        let stack = NSStackView(views: [title, intro, needs, onlyBox, onlyNote, pickerHolder, heading("Wake word"), wakeBox, wakeNote, heading("What talking needs"), micRow, speechRow, accurateRow, automation, heading("Then, in FriedLiver"), then, buttons])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 8
        stack.edgeInsets = NSEdgeInsets(top: 18, left: 22, bottom: 18, right: 22)
        stack.setCustomSpacing(14, after: pickerHolder)
        stack.translatesAutoresizingMaskIntoConstraints = false
        let content = NSView()
        content.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            stack.topAnchor.constraint(equalTo: content.topAnchor),
            stack.bottomAnchor.constraint(lessThanOrEqualTo: content.bottomAnchor),
            buttons.widthAnchor.constraint(equalTo: stack.widthAnchor, constant: -44),
        ])
        w.contentView = content
        window = w
    }

    private func heading(_ text: String) -> NSTextField {
        let label = NSTextField(labelWithString: text)
        label.font = .systemFont(ofSize: 13, weight: .semibold)
        return label
    }

    private func refresh() {
        let phrase = self.phrase()
        let only = onlyMaya()
        intro.stringValue = only
            ? "Maya is the button at the top of your screen. Click it and talk, or turn on the wake word and say “\(phrase), open TextEdit and type hello”."
            : "Pick a character. Its name is your wake word: say “\(phrase), open TextEdit and type hello”."
        onlyBox.state = only ? .on : .off
        // Only Maya: no character to pick; her name is the wake word.
        pickerHolder.arrangedSubviews.forEach { $0.removeFromSuperview() }
        if !only { pickerHolder.addArrangedSubview(CharacterPicker(tiles())) }
        pickerHolder.isHidden = only
        wakeBox.title = "Listen for “\(phrase)”"
        wakeBox.state = wakeOn() ? .on : .off
        refreshAccess()
    }

    private func refreshAccess() {
        micRow.show(SetupWindowController.microphone())
        speechRow.show(SetupWindowController.speech())
        let a = accurate()
        accurateRow.show(words: a.words, good: a.words.hasPrefix("✓"), button: a.button)
        let line = FirstRun.missingLine(missing())
        needs.stringValue = line ?? ""
        needs.isHidden = line == nil
    }

    /// The row's button: macOS's own prompt the first time, the pane after a no.
    private func handle(_ access: FirstRun.Access, pane: String, ask: (@escaping () -> Void) -> Void) {
        switch FirstRun.offer(access) {
        case .ask: ask { DispatchQueue.main.async { [weak self] in self?.refreshAccess() } }
        case .openSettings: if let url = URL(string: pane) { NSWorkspace.shared.open(url) }
        case .none: break
        }
    }

    @objc private func wakeToggled() {
        setWake(wakeBox.state == .on)
        refreshAccess()
    }

    @objc private func onlyToggled() {
        setOnlyMaya(onlyBox.state == .on)
        refresh()
    }

    func windowWillClose(_ notification: Notification) {
        timer?.invalidate()
        timer = nil
    }
}

/// One permission: its name, its state in words, why, and its button (Allow… / Open Settings).
final class AccessRow: NSStackView {
    var act: () -> Void = {}
    private let state = NSTextField(labelWithString: "")
    private let button = SetupButton(title: "Allow…") {}

    init(name: String, why: String) {
        super.init(frame: .zero)
        orientation = .horizontal
        alignment = .firstBaseline
        spacing = 8
        let label = NSTextField(labelWithString: name)
        label.font = .systemFont(ofSize: 13, weight: .medium)
        let reason = NSTextField(wrappingLabelWithString: why)
        reason.textColor = .secondaryLabelColor
        reason.font = .systemFont(ofSize: 11)
        reason.preferredMaxLayoutWidth = 260
        button.run = { [weak self] in self?.act() }
        setViews([label, state, reason, button], in: .leading)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    func show(_ access: FirstRun.Access) {
        switch FirstRun.offer(access) {
        case .none: show(words: FirstRun.words(access), good: access == .granted, button: nil)
        case .ask: show(words: FirstRun.words(access), good: false, button: "Allow…")
        case .openSettings: show(words: FirstRun.words(access), good: false, button: "Open Settings")
        }
    }

    /// Its state in words (green when all is well), and its button's title, or no button.
    func show(words: String, good: Bool, button title: String?) {
        state.stringValue = words
        state.textColor = good ? .systemGreen : .secondaryLabelColor
        button.isHidden = title == nil
        if let title { button.title = title }
        setAccessibilityLabel("\(state.stringValue)")
    }
}

/// A push button that runs a closure.
final class SetupButton: NSButton {
    var run: () -> Void

    init(title: String, run: @escaping () -> Void) {
        self.run = run
        super.init(frame: .zero)
        self.title = title
        bezelStyle = .rounded
        target = self
        action = #selector(fire)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    @objc private func fire() {
        run()
    }
}
