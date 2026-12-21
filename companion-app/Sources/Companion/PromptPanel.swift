import AppKit
import CompanionCore

/// A panel that takes the keyboard without bringing Companion forward, like Spotlight's.
private final class KeyPanel: NSPanel {
    var onEscape: () -> Void = {}

    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { onEscape() }
}

/// Where you type a prompt for a connected app: a small box over the character with the app's windows to
/// choose from. Return sends it; Escape puts the box away.
final class PromptPanelController: NSObject, NSTextFieldDelegate {
    private let panel: KeyPanel
    private let field = NSTextField()
    private let target = NSPopUpButton()
    private let heading = NSTextField(labelWithString: "")
    private let micButton = NSButton()
    private let speech = SpeechListener()
    private var onSend: (String, [Int?]) -> Void = { _, _ in }
    private var onLocalSend: ((String) -> Void)?
    private var onListenError: ((String) -> Void)?
    /// Just before the mic opens: what is being said aloud stops.
    var willListen: () -> Void = {}
    private var onCancel: (() -> Void)?
    /// The windows each choice in the list stands for: one window, or all of them.
    private var choices: [[Int?]] = []

    override init() {
        panel = KeyPanel(contentRect: NSRect(x: 0, y: 0, width: 420, height: 112), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        super.init()
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .companion
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.onEscape = { [weak self] in
            self?.close()
            self?.onCancel?()
        }

        let background = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: 420, height: 112))
        background.material = .popover
        background.state = .active
        background.blendingMode = .behindWindow
        background.wantsLayer = true
        background.layer?.cornerRadius = 14
        background.layer?.masksToBounds = true

        heading.font = .systemFont(ofSize: 12, weight: .semibold)
        heading.textColor = .secondaryLabelColor
        heading.frame = NSRect(x: 16, y: 84, width: 388, height: 16)

        field.frame = NSRect(x: 14, y: 46, width: 392, height: 30)
        field.font = .systemFont(ofSize: 15)
        field.placeholderString = "Type a prompt, then Return"
        field.bezelStyle = .roundedBezel
        field.delegate = self
        field.target = self
        field.action = #selector(send)

        target.frame = NSRect(x: 12, y: 10, width: 300, height: 26)
        target.font = .systemFont(ofSize: 12)

        let button = NSButton(title: "Send", target: self, action: #selector(send))
        button.bezelStyle = .rounded
        button.keyEquivalent = "\r"
        button.frame = NSRect(x: 322, y: 8, width: 86, height: 30)

        micButton.bezelStyle = .rounded
        micButton.target = self
        micButton.action = #selector(toggleListen)
        micButton.frame = NSRect(x: 14, y: 8, width: 108, height: 30)
        updateMicButton(listening: false)

        [heading, field, target, micButton, button].forEach(background.addSubview)
        panel.contentView = background
    }

    var isVisible: Bool { panel.isVisible }

    /// Opens the box over `character` for one connected app. `windows` are its open windows; `preferred` is
    /// the one to offer first. `send` gets the prompt and the windows it is for.
    func open(for connection: Connection, windows: [ReachWindow], preferred: Int?, over character: NSRect, on screen: NSRect, send: @escaping (String, [Int?]) -> Void) {
        speech.stop()
        updateMicButton(listening: false)
        onLocalSend = nil
        onListenError = nil
        onSend = send
        target.isHidden = false
        micButton.isHidden = true
        heading.stringValue = "Prompt \(connection.name)" + (connection.submit == .none ? "  ·  pasted, not sent" : "  ·  sent with \(connection.submit.label)")
        target.removeAllItems()
        choices = []
        if windows.isEmpty {
            target.addItem(withTitle: "Its front window")
            choices.append([nil])
        } else {
            for (window, label) in zip(windows, Reach.labels(for: windows)) {
                target.addItem(withTitle: label)
                choices.append([window.index])
            }
            if windows.count > 1 {
                target.menu?.addItem(.separator())
                choices.append([]) // the separator's place in the list
                target.addItem(withTitle: "All \(windows.count) windows")
                choices.append(windows.map { Optional($0.index) })
            }
            if let preferred, let at = windows.firstIndex(where: { $0.index == preferred }) { target.selectItem(at: at) }
        }
        field.stringValue = ""

        let size = panel.frame.size
        var x = character.midX - size.width / 2
        x = min(max(x, screen.minX + 8), screen.maxX - size.width - 8)
        var y = character.maxY + 10
        if y + size.height > screen.maxY { y = max(screen.minY + 8, character.minY - size.height - 10) }
        panel.setFrameOrigin(NSPoint(x: x, y: y))
        panel.showOnEverySpace()
        panel.makeKey()
        panel.makeFirstResponder(field)
    }

    /// Opens the box over `character` for an on-device Apple Intelligence direction (optionally starting voice listening immediately).
    func openLocal(over character: NSRect, on screen: NSRect, listenNow: Bool = false, onError: @escaping (String) -> Void = { _ in }, onCancel: @escaping () -> Void = {}, send: @escaping (String) -> Void) {
        speech.stop()
        onLocalSend = send
        onListenError = onError
        self.onCancel = onCancel
        target.isHidden = true
        micButton.isHidden = false
        heading.stringValue = listenNow ? "Listening…  ·  pauses 1.6s to send" : "Ask Apple Intelligence  ·  on-device"
        field.stringValue = ""

        let size = panel.frame.size
        var x = character.midX - size.width / 2
        x = min(max(x, screen.minX + 8), screen.maxX - size.width - 8)
        var y = character.maxY + 10
        if y + size.height > screen.maxY { y = max(screen.minY + 8, character.minY - size.height - 10) }
        panel.setFrameOrigin(NSPoint(x: x, y: y))
        panel.showOnEverySpace()
        panel.makeKey()
        panel.makeFirstResponder(field)
        if listenNow { startListening() } else { updateMicButton(listening: false) }
    }

    func close() {
        speech.stop()
        updateMicButton(listening: false)
        panel.orderOut(nil)
    }

    @objc private func toggleListen() {
        if speech.isListening {
            let current = Reach.prompt(field.stringValue)
            speech.stop()
            updateMicButton(listening: false)
            heading.stringValue = "Ask Apple Intelligence  ·  on-device"
            if let current, let local = onLocalSend {
                close()
                local(current)
            }
        } else {
            startListening()
        }
    }

    private func startListening() {
        willListen()
        updateMicButton(listening: true)
        heading.stringValue = "Listening…  ·  speak your direction"
        speech.start(
            onText: { [weak self] text in
                self?.field.stringValue = text
            },
            onFinish: { [weak self] final in
                guard let self, let local = self.onLocalSend else { return }
                self.updateMicButton(listening: false)
                self.close()
                local(final)
            },
            onError: { [weak self] message in
                guard let self else { return }
                self.updateMicButton(listening: false)
                self.heading.stringValue = "Ask Apple Intelligence  ·  on-device"
                self.onListenError?(message)
            }
        )
    }

    private func updateMicButton(listening: Bool) {
        micButton.title = listening ? "Stop" : "Listen"
        micButton.image = NSImage(systemSymbolName: listening ? "mic.fill" : "mic", accessibilityDescription: "Listen")
        micButton.imagePosition = .imageLeading
    }

    @objc private func send() {
        guard let prompt = Reach.prompt(field.stringValue) else { NSSound.beep(); return }
        if let local = onLocalSend {
            close()
            local(prompt)
            return
        }
        let chosen = choices.indices.contains(target.indexOfSelectedItem) ? choices[target.indexOfSelectedItem] : [nil]
        guard !chosen.isEmpty else { return }
        close()
        onSend(prompt, chosen)
    }
}
