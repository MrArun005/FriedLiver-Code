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
    private var onSend: (String, [Int?]) -> Void = { _, _ in }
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
        panel.onEscape = { [weak self] in self?.close() }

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

        [heading, field, target, button].forEach(background.addSubview)
        panel.contentView = background
    }

    var isVisible: Bool { panel.isVisible }

    /// Opens the box over `character` for one connected app. `windows` are its open windows; `preferred` is
    /// the one to offer first. `send` gets the prompt and the windows it is for.
    func open(for connection: Connection, windows: [ReachWindow], preferred: Int?, over character: NSRect, on screen: NSRect, send: @escaping (String, [Int?]) -> Void) {
        onSend = send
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
        panel.makeKeyAndOrderFront(nil)
        panel.makeFirstResponder(field)
    }

    func close() {
        panel.orderOut(nil)
    }

    @objc private func send() {
        guard let prompt = Reach.prompt(field.stringValue) else { NSSound.beep(); return }
        let chosen = choices.indices.contains(target.indexOfSelectedItem) ? choices[target.indexOfSelectedItem] : [nil]
        guard !chosen.isEmpty else { return }
        close()
        onSend(prompt, chosen)
    }
}
