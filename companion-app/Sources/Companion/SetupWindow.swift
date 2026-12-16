import AppKit
import AVFoundation
import CompanionCore
import Speech

/// The Companion's first launch (CompanionCore/FirstRun.swift): a character (its name is the wake word), the wake word,
/// and the two permissions talking needs, each with its live state (asked again every second while the window shows,
/// so a switch turned on in System Settings ticks here by itself) and a button: ask macOS the first time, the exact
/// pane once refused. Then FriedLiver's own setup, for the agent, app control and a try. Shown on launch until Done;
/// the menu's App Control › Set Up Companion… opens it again.
final class SetupWindowController: NSObject, NSWindowDelegate {
    /// The built-in characters as tiles (the chosen one marked).
    var tiles: () -> [PickerTile] = { [] }
    var phrase: () -> String = { "Hey FriedLiver" }
    var wakeOn: () -> Bool = { false }
    var setWake: (Bool) -> Void = { _ in }
    var done: () -> Void = {}

    private var window: NSWindow?
    private var timer: Timer?
    private let pickerHolder = NSStackView()
    private let intro = NSTextField(wrappingLabelWithString: "")
    private let wakeBox = NSButton(checkboxWithTitle: "", target: nil, action: nil)
    private let micRow = AccessRow(name: "Microphone", why: "To hear what you say. Optional: typing works without it.")
    private let speechRow = AccessRow(name: "Speech Recognition", why: "Turns what you say into text, on this Mac only.")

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

    func show() {
        if window == nil { build() }
        refresh()
        NSApp.activate(ignoringOtherApps: true)
        window?.center()
        window?.makeKeyAndOrderFront(nil)
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.refreshAccess() }
    }

    /// Something changed elsewhere (a character chosen in FriedLiver's setup): redraw if showing.
    func changed() {
        if isShown { refresh() }
    }

    private func build() {
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 560, height: 640), styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        w.title = "Set Up Companion"
        w.isReleasedWhenClosed = false
        w.delegate = self

        let title = NSTextField(labelWithString: "Set up your Companion")
        title.font = .systemFont(ofSize: 18, weight: .semibold)
        intro.textColor = .secondaryLabelColor
        intro.preferredMaxLayoutWidth = 500

        pickerHolder.orientation = .vertical

        wakeBox.target = self
        wakeBox.action = #selector(wakeToggled)
        let wakeNote = NSTextField(wrappingLabelWithString: "Heard on this Mac only; the audio is never kept. ⌃⌥M mutes it from any app.")
        wakeNote.textColor = .secondaryLabelColor
        wakeNote.font = .systemFont(ofSize: 11)
        wakeNote.preferredMaxLayoutWidth = 500

        micRow.act = { [weak self] in self?.handle(SetupWindowController.microphone(), pane: FirstRun.microphonePane) { done in AVCaptureDevice.requestAccess(for: .audio) { _ in done() } } }
        speechRow.act = { [weak self] in self?.handle(SetupWindowController.speech(), pane: FirstRun.speechPane) { done in SFSpeechRecognizer.requestAuthorization { _ in done() } } }
        let automation = NSTextField(wrappingLabelWithString: "Automation is only for Now Playing (Spotify, Music): macOS asks the first time you use it.")
        automation.textColor = .secondaryLabelColor
        automation.font = .systemFont(ofSize: 11)
        automation.preferredMaxLayoutWidth = 500

        let then = NSTextField(wrappingLabelWithString: "Then FriedLiver’s own setup picks the agent your requests go to (you sign in to it yourself), how much it does in your apps before asking, its permissions, and a quick try.")
        then.textColor = .secondaryLabelColor
        then.preferredMaxLayoutWidth = 500

        let editor = ClosureButton(title: "Continue in FriedLiver") { if let url = URL(string: FirstRun.editorSetup) { NSWorkspace.shared.open(url) } }
        let finish = ClosureButton(title: "Done") { [weak self] in
            self?.done()
            self?.window?.close()
        }
        finish.keyEquivalent = "\r"
        let buttons = NSStackView(views: [NSView(), editor, finish])
        buttons.orientation = .horizontal
        buttons.distribution = .gravityAreas

        let stack = NSStackView(views: [title, intro, pickerHolder, heading("Wake word"), wakeBox, wakeNote, heading("Permissions for talking"), micRow, speechRow, automation, heading("Then, in FriedLiver"), then, buttons])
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
        intro.stringValue = "Pick a character. Its name is your wake word: say “\(phrase), open TextEdit and type hello”."
        pickerHolder.arrangedSubviews.forEach { $0.removeFromSuperview() }
        pickerHolder.addArrangedSubview(CharacterPicker(tiles()))
        wakeBox.title = "Listen for “\(phrase)”"
        wakeBox.state = wakeOn() ? .on : .off
        refreshAccess()
    }

    private func refreshAccess() {
        micRow.show(SetupWindowController.microphone())
        speechRow.show(SetupWindowController.speech())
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
    private let button = ClosureButton(title: "Allow…") {}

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
        state.stringValue = FirstRun.words(access)
        state.textColor = access == .granted ? .systemGreen : .secondaryLabelColor
        switch FirstRun.offer(access) {
        case .none: button.isHidden = true
        case .ask: button.isHidden = false; button.title = "Allow…"
        case .openSettings: button.isHidden = false; button.title = "Open Settings"
        }
        setAccessibilityLabel("\(state.stringValue)")
    }
}

/// A push button that runs a closure.
final class ClosureButton: NSButton {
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
