import AppKit
import Carbon.HIToolbox
import SwiftUI

/// Her one window: no title bar, above other windows, and it takes the keyboard without taking the front from the app the
/// person is in, so "close this tab" still means theirs.
final class Panel: NSPanel {
    var escape: () -> Void = {}
    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { escape() }
}

struct RootView: View {
    @ObservedObject var maya: Maya
    @ObservedObject var mic: Talk
    @ObservedObject var allowed: Allowed
    @ObservedObject var place: Place
    var send: (String) -> Void
    var welcomed: () -> Void
    var sized: (CGSize) -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: place.small ? 20 : Size.corner, style: .continuous)
        Group {
            if place.small {
                PillView(maya: maya, mic: mic) { place.small = false }
            } else {
                Group {
                    switch maya.page {
                    case .talk: TalkView(maya: maya, mic: mic, send: send)
                    case .settings: SettingsView(maya: maya, allowed: allowed)
                    case .models: ModelsView(maya: maya)
                    case .welcome: WelcomeView(maya: maya, allowed: allowed, done: welcomed)
                    }
                }
                .frame(width: Size.width)
            }
        }
        .background { ZStack { Blur(); Tone.ground } }
        .clipShape(shape)
        .overlay(shape.strokeBorder(Tone.line))
        .fixedSize()
        .background(GeometryReader { g in Color.clear.onAppear { sized(g.size) }.onChange(of: g.size) { _, s in sized(s) } })
    }
}

/// Whether she is the whole window, or the small one at the top while she works in front.
@MainActor
final class Place: ObservableObject {
    @Published var small = false
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let maya = Maya()
    private let mic = Talk()
    private let allowed = Allowed()
    private let place = Place()
    private var panel: Panel!
    private var item: NSStatusItem!
    private var key: GlobalHotKey?
    private let welcomedKey = "welcomed"
    /// Whether the window has been put in its place once: from then on it stays where the person has it.
    private var placed = false

    func applicationDidFinishLaunching(_ note: Notification) {
        let panel = Panel(contentRect: NSRect(x: 0, y: 0, width: Size.width, height: 72), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isMovableByWindowBackground = true
        panel.hidesOnDeactivate = false
        panel.title = "Maya"
        panel.escape = { [weak self] in self?.hide() }
        let root = RootView(maya: maya, mic: mic, allowed: allowed, place: place, send: { [weak self] in self?.send($0) }, welcomed: { [weak self] in self?.welcomed() }, sized: { [weak self] in self?.fit($0) })
        let host = NSHostingView(rootView: root)
        host.sizingOptions = []
        panel.contentView = host
        self.panel = panel

        maya.needsYou = { [weak self] in self?.place.small = false; self?.show() }
        maya.over = { [weak self] in
            // The next on her list begins at once: her window stays out of its way.
            guard let self, self.place.small, self.maya.next.isEmpty else { return }
            self.place.small = false
            self.show()
        }
        maya.began = { [weak self] in if let self, self.maya.settings.works == "front" { self.place.small = true } }
        maya.aloud = { [weak self] in self?.mic.say($0) }
        mic.said = { [weak self] in self?.send($0) }
        mic.begun = { [weak self] in self?.maya.near() }

        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "circle.hexagongrid.fill", accessibilityDescription: "Maya")
        let menu = NSMenu()
        menu.addItem(withTitle: "Open Maya", action: #selector(show), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Stop", action: #selector(stop), keyEquivalent: "").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "Settings", action: #selector(settings), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Quit Maya", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        item.menu = menu
        key = GlobalHotKey(keyCode: UInt32(kVK_Space), modifiers: UInt32(optionKey), action: { [weak self] in self?.toggle() })
        // Copy, paste and undo reach a text field only through a menu that has them.
        NSApp.mainMenu = editMenu()

        if CommandLine.arguments.contains("--voice") { return mic.check() }
        if let state = demo { return picture(state) }
        if !UserDefaults.standard.bool(forKey: welcomedKey) { maya.page = .welcome }
        maya.start()
        show()
    }

    private func editMenu() -> NSMenu {
        let bar = NSMenu()
        let app = NSMenuItem(), edit = NSMenuItem()
        app.submenu = NSMenu()
        app.submenu?.addItem(withTitle: "Quit Maya", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let e = NSMenu(title: "Edit")
        e.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        e.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        e.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        e.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        e.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        edit.submenu = e
        bar.items = [app, edit]
        return bar
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        show()
        return false
    }

    func applicationWillTerminate(_ note: Notification) { maya.quit() }

    private func send(_ words: String) {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        let front = NSWorkspace.shared.frontmostApplication.flatMap { $0 == .current ? nil : $0.localizedName }
        maya.ask(text, front: front)
        // She works where the person watches: her window leaves the middle of the screen. What is said while she works may
        // be a question, so there it stays as it is.
        if maya.settings.works == "front", !maya.busy { place.small = true }
    }

    private func welcomed() {
        UserDefaults.standard.set(true, forKey: welcomedKey)
        maya.page = .talk
        show()
    }

    /// The window takes its content's size with its top where it was; the small one sits at the top of the screen.
    private func fit(_ size: CGSize) {
        guard size.width > 0, size.height > 0, let screen = panel.screen ?? NSScreen.main else { return }
        let at = screen.visibleFrame
        var frame = panel.frame
        let stays = placed && !place.small && abs(frame.width - size.width) < 1
        let top = place.small ? at.maxY - 8 : stays ? frame.maxY : at.maxY - at.height * 0.16
        let middle = stays ? frame.midX : at.midX
        placed = true
        frame.size = size
        frame.origin = NSPoint(x: (middle - size.width / 2).rounded(), y: max(at.minY + 8, (top - size.height).rounded()))
        panel.setFrame(frame, display: true)
        panel.invalidateShadow()
    }

    @objc private func show() {
        panel.orderFrontRegardless()
        if !place.small {
            panel.makeKey()
            maya.near()
            NotificationCenter.default.post(name: .mayaShown, object: nil)
        }
    }

    private func hide() {
        if maya.busy { place.small = true } else { panel.orderOut(nil) }
    }

    private func toggle() {
        if place.small { place.small = false; return show() }
        panel.isVisible && panel.isKeyWindow ? hide() : show()
    }

    @objc private func stop() { maya.stop() }

    @objc private func settings() {
        maya.page = .settings
        place.small = false
        show()
    }

    // MARK: pictures of each page, for the checks (scripts/pictures.sh)

    private var demo: String? {
        let a = CommandLine.arguments
        return a.firstIndex(of: "--picture").flatMap { a.indices.contains($0 + 1) ? a[$0 + 1] : nil }
    }

    private func picture(_ demo: String) {
        let parts = demo.split(separator: "-")
        NSApp.appearance = NSAppearance(named: parts.last == "light" ? .aqua : .darkAqua)
        maya.ready = true
        maya.found = ["claude", "codex"]
        maya.settings.asks = "money"
        let steps = [Step(id: "1", title: "Open Calendar", state: "done"), Step(id: "2", title: "Go to Friday, 9 January", state: "done"), Step(id: "3", title: "New event “Dentist”, 10:00 to 10:30", state: "running")]
        switch parts.first {
        case "working":
            maya.request = "Put a dentist visit in my calendar for Friday at 10"
            maya.steps = steps
            maya.busy = true
            maya.next = [.init(id: "1", text: "Find a cheap flight to Delhi"), .init(id: "2", text: "Email Dana the report")]
            maya.note = "An ounce is about 28 grams."
        case "pill":
            maya.steps = steps
            maya.busy = true
            place.small = true
        case "done":
            maya.request = "Put a dentist visit in my calendar for Friday at 10"
            maya.steps = steps.map { Step(id: $0.id, title: $0.title, state: "done") }
            maya.answer = "Done. **Dentist** is in your calendar on Friday, 9 January, from 10:00 to 10:30."
        case "pay":
            maya.request = "Order the same coffee as last week"
            maya.steps = [Step(id: "1", title: "Open the shop in Chrome", state: "done"), Step(id: "2", title: "Add “House blend, 250 g”", state: "done")]
            maya.busy = true
            maya.cards = [Card(id: "c", kind: "bridge", title: "Pay · ₹499 · Coffee shop", detail: "Press “Place order” in Chrome", hold: true, money: true)]
        case "question":
            maya.request = "Message Dana that I’m late"
            maya.busy = true
            maya.cards = [Card(id: "c", kind: "question", title: "Which Dana?", detail: "", hold: false, money: false, fields: [.init(key: "a", title: "", type: "choice", options: [.init(value: "1", title: "Dana Lee", description: "Messages, yesterday"), .init(value: "2", title: "Dana Roy", description: "WhatsApp")], required: true)])]
        case "settings": maya.page = .settings
        case "models":
            maya.here = [.init(name: "Ollama", url: "http://127.0.0.1:11434/v1", models: ["qwen3:8b", "llama3.2:3b"])]
            maya.page = .models
        case "welcome": maya.page = .welcome
        default: break
        }
        show()
    }
}

@main
enum Main {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }
}
