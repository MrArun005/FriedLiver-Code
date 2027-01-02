import AppKit
import AVFoundation
import Carbon.HIToolbox
import Combine
import CompanionCore
import Speech
import SwiftUI

extension NSWindow.Level {
    /// Just in front of the Dock, as FriedLiver's own (CharacterWindow.swift).
    static let companion = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.dockWindow)) + 1)
}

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
        let shape = RoundedRectangle(cornerRadius: Size.corner, style: .continuous)
        Group {
            if !place.open {
                AskView(maya: maya, allowed: allowed) { place.asked = false }
            } else {
                Group {
                    switch maya.page {
                    case .talk: TalkView(maya: maya, mic: mic, allowed: allowed, send: send)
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

/// Whether the person has her window open. Shut, only her button at the top of the screen shows (OrbPanel.swift, the one
/// FriedLiver has), and under it what waits for the person.
@MainActor
final class Place: ObservableObject {
    @Published var open = false
    /// The person clicked her button's line to see what waits for them. Nothing opens by itself.
    @Published var asked = false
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
    private var watching: Set<AnyCancellable> = []
    private let orb = OrbController()
    private lazy var guest = Guest(maya: maya, mic: mic)
    /// Her window was open when a job began in front: it comes back with the answer.
    private var back = false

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

        maya.over = { [weak self] in self?.over() }
        maya.began = { [weak self] in
            // She works where the person watches: her window leaves the middle of the screen.
            guard let self, self.maya.settings.works == "front", self.place.open else { return }
            self.back = true
            self.place.open = false
        }
        maya.aloud = { [weak self] in
            self?.mic.say($0)
            self?.tell($0)
        }
        mic.said = { [weak self] in if let self { self.send($0, how: self.guest.on ? "demo" : "voice") } }
        mic.mark = { [weak self] in self?.maya.mark($0) }
        mic.begun = { [weak self] in self?.maya.near() }
        mic.working = { [weak self] in self.map { $0.maya.busy || $0.guest.on } ?? false }
        guest.tell = { [weak self] in self?.tell($0) }
        allowed.$uses.removeDuplicates().sink { [weak self] on in
            // Told before the new value is stored: asked again a moment later.
            guard on else { return }
            Task { @MainActor in self?.goOn() }
        }.store(in: &watching)
        for trouble in [maya.$trouble, mic.$trouble] {
            trouble.removeDuplicates().sink { [weak self] t in
                if !t.isEmpty { self?.tell(t) }
            }.store(in: &watching)
        }
        place.$open.combineLatest(place.$asked).sink { [weak self] _ in Task { @MainActor in self?.arrange() } }.store(in: &watching)
        // Another card, or none: it waits unseen until it is clicked too.
        maya.$cards.map { $0.first?.id ?? "" }.removeDuplicates().sink { [weak self] _ in self?.place.asked = false }.store(in: &watching)
        maya.$held.removeDuplicates().sink { [weak self] _ in self?.place.asked = false }.store(in: &watching)
        button()

        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = Self.sign
        let menu = NSMenu()
        menu.addItem(withTitle: "Open Maya", action: #selector(show), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Stop", action: #selector(stop), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Start or Stop the Demo", action: #selector(demonstrate), keyEquivalent: "").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "Settings", action: #selector(settings), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Show the Log", action: #selector(log), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Put Maya Back at the Top", action: #selector(toTop), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Quit Maya", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        item.menu = menu
        orb.menu = { menu }
        key = GlobalHotKey(keyCode: UInt32(kVK_Space), modifiers: UInt32(optionKey), action: { [weak self] in self?.type() })
        // Copy, paste and undo reach a text field only through a menu that has them.
        NSApp.mainMenu = editMenu()

        if CommandLine.arguments.contains("--voice") { return mic.check() }
        if CommandLine.arguments.contains("--guest") { return guest.check() }
        if let state = demo { return picture(state) }
        maya.start()
        orb.show()
        if CommandLine.arguments.contains("--demo") { return film() }
        guard UserDefaults.standard.bool(forKey: welcomedKey) else {
            maya.page = .welcome
            return show()
        }
    }

    /// The demo by itself from her start to its end, for the video (.github/workflows/maya-video.yml).
    private func film() {
        Task {
            for _ in 0..<600 where !maya.ready { try? await Task.sleep(for: .seconds(0.1)) }
            guest.tell = { [weak self] in
                print("demo: \($0)")
                self?.tell($0)
            }
            guest.short = CommandLine.arguments.contains("--short")
            guest.toggle()
            while guest.on { try? await Task.sleep(for: .seconds(0.5)) }
            try? await Task.sleep(for: .seconds(3))
            print("demo: over")
            NSApp.terminate(nil)
        }
    }

    /// Her sign for the menu bar, in whatever colour that wants.
    private static let sign: NSImage = {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { _ in
            NSColor.black.setFill()
            for (i, m) in Orb.mark.enumerated() {
                NSBezierPath(roundedRect: NSRect(x: 1.5 + CGFloat(i) * 3.25, y: 3 + 12 * m.top, width: 2, height: 12 * (m.bottom - m.top)), xRadius: 1, yRadius: 1).fill()
            }
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Maya"
        return image
    }()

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

    private func send(_ words: String, how: String = "typed") {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        // Without it nothing she starts can be finished: said before the first step, and the request kept.
        guard AXIsProcessTrusted() else {
            maya.trouble = ""
            maya.request = text
            maya.held = text
            mic.say("macOS has to let me use your apps first. Turn on Maya in the list, and I’ll start.")
            allowed.askToUse()
            allowed.watch(true)
            return
        }
        maya.held = ""
        // A question of macOS's own (may she use System Events?) is no app the person works in: the one with the menu bar is.
        let w = NSWorkspace.shared
        let front = [w.frontmostApplication, w.menuBarOwningApplication].compactMap { $0 }.first { $0 != .current && $0.activationPolicy == .regular }?.localizedName
        maya.ask(text, front: front, how: how)
    }

    /// macOS lets her use apps now: what was asked before it did.
    private func goOn() {
        guard !maya.held.isEmpty, AXIsProcessTrusted() else { return }
        allowed.watch(false)
        send(maya.held)
    }

    private func welcomed() {
        UserDefaults.standard.set(true, forKey: welcomedKey)
        maya.page = .talk
        place.open = false
        orb.note("Click to talk · ⌥Space to type", sticky: true)
    }

    // MARK: her button

    private func button() {
        Orb.home = "Maya"
        OrbController.signed = true
        OrbController.micSays = { $0 == .open ? "Listening. Click to stop." : "Talk to Maya" }
        orb.state = { [weak self] in self?.now() ?? Orb.Input() }
        orb.words = { [weak self] in self?.mic.words ?? "" }
        orb.sound = { [weak self] in self?.mic.on == true ? .open : .closed }
        orb.onMute = { [weak self] in self?.mic.toggle() }
        orb.onListen = { [weak self] in if let self, !self.mic.on { self.mic.toggle() } }
        orb.onStop = { [weak self] in
            guard let self else { return }
            self.guest.stop()
            // The job; else what she is saying; else the listening.
            if self.maya.busy { self.maya.stop(); self.mic.quieten() } else if self.mic.speaking { self.mic.quieten() } else { self.mic.stop() }
        }
        orb.onSend = { [weak self] text, done in
            guard let self, self.maya.ready else { return done(false) }
            self.send(text)
            done(true)
        }
        orb.onOpen = { [weak self] in
            guard let self else { return }
            guard self.waits else { return self.show() }
            self.place.asked.toggle()
            if self.place.asked { Task { @MainActor in self.panel.makeKey() } }
        }
        orb.onSetUp = { [weak self] in self?.settings() }
        orb.moved = { [weak self] in if let self, !self.place.open { self.arrange() } }
    }

    /// What she is doing, for her button.
    private func now() -> Orb.Input {
        let may = AVCaptureDevice.authorizationStatus(for: .audio) != .denied && SFSpeechRecognizer.authorizationStatus() != .denied
        var tasks: [AgentChat] = []
        if let card = maya.cards.first {
            tasks = [AgentChat(id: card.id, title: card.title, agent: "Maya", status: "", ask: card.title, state: "waiting")]
        } else if !maya.held.isEmpty {
            tasks = [AgentChat(id: "held", title: "", agent: "Maya", status: "", ask: "let me use your apps", state: "waiting")]
        } else if maya.busy {
            let more = maya.next.isEmpty ? "" : " · \(maya.next.count) next"
            tasks = [AgentChat(id: "now", title: maya.request, agent: "Maya", status: "", state: "working", doing: (maya.step?.title ?? "Thinking…") + more)]
        }
        return Orb.Input(voiceOk: may, hearing: mic.on && !mic.speaking && (!maya.busy || !mic.words.isEmpty), level: mic.level, speaking: mic.speaking && maya.cards.isEmpty, working: maya.busy, tasks: tasks)
    }

    /// A line of hers under the button, where her window is not open; a click on it opens that.
    private func tell(_ text: String) {
        guard !place.open else { return }
        orb.note(Talk.spoken(text), sticky: true) { [weak self] in self?.show() }
    }

    private func over() {
        // The next on her list begins at once: her window stays out of its way.
        guard maya.next.isEmpty else { return }
        if back {
            back = false
            show()
        } else if maya.answer.isEmpty, maya.trouble.isEmpty {
            orb.acknowledge("Done")
        }
    }

    // MARK: her window

    /// Something waits for the person: a card, or macOS's own switch.
    private var waits: Bool { !maya.cards.isEmpty || !maya.held.isEmpty }

    /// On screen only when the person has it open, or asked to see what waits for them.
    private func arrange() {
        guard panel != nil else { return }
        guard place.open || place.asked && waits else { return panel.orderOut(nil) }
        fit(panel.contentView?.fittingSize ?? panel.frame.size)
        panel.orderFrontRegardless()
    }

    /// The window takes its content's size with its top where it was; what waits for the person sits under her button.
    private func fit(_ size: CGSize) {
        guard size.width > 0, size.height > 0, let screen = panel.screen ?? NSScreen.main else { return }
        let under = orb.whereItShows
        let at = place.open ? screen.visibleFrame : under.screen
        var frame = panel.frame
        let stays = placed && place.open && abs(frame.width - size.width) < 1
        // Clear of the button and its line of words.
        let top = !place.open ? under.frame.minY + 22 : stays ? frame.maxY : at.maxY - at.height * 0.16
        let middle = !place.open ? under.frame.midX : stays ? frame.midX : at.midX
        placed = placed || place.open
        frame.size = size
        frame.origin = NSPoint(x: min(max((middle - size.width / 2).rounded(), at.minX + 8), at.maxX - size.width - 8), y: max(at.minY + 8, (top - size.height).rounded()))
        panel.setFrame(frame, display: true)
        panel.invalidateShadow()
    }

    @objc private func show() {
        place.open = true
        arrange()
        panel.makeKey()
        maya.near()
        NotificationCenter.default.post(name: .mayaShown, object: nil)
    }

    private func hide() {
        back = false
        place.open = false
        place.asked = false
    }

    /// ⌥Space: the box under her button, or her open window shut.
    private func type() {
        if place.open { return hide() }
        maya.near()
        orb.openTypeBox("")
    }

    /// Every request, step and time of hers (standalone/runLog.ts), on this Mac only.
    @objc private func log() {
        let logs = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Maya/logs")
        let rows = logs.appendingPathComponent("requests.csv")
        if FileManager.default.fileExists(atPath: rows.path) { NSWorkspace.shared.activateFileViewerSelecting([rows]) } else { tell("No log yet: ask me something first.") }
    }

    @objc private func toTop() { orb.toTop() }

    @objc private func stop() {
        guest.stop()
        maya.stop()
    }

    /// Somebody talks with her by himself (Guest.swift), for showing her.
    @objc private func demonstrate() {
        guard guest.on || AXIsProcessTrusted() else {
            tell("First turn on Maya under Accessibility, then start the demo.")
            allowed.askToUse()
            return
        }
        guest.toggle()
    }

    @objc private func settings() {
        maya.page = .settings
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
        /// Her button alone, as she is on screen; else her window is open.
        var button = false
        let steps = [Step(id: "1", title: "Open Calendar", state: "done"), Step(id: "2", title: "Go to Friday, 9 January", state: "done"), Step(id: "3", title: "New event “Dentist”, 10:00 to 10:30", state: "running")]
        switch parts.first {
        case "working":
            maya.request = "Put a dentist visit in my calendar for Friday at 10"
            maya.steps = steps
            maya.busy = true
            maya.next = [.init(id: "1", text: "Find a cheap flight to Delhi"), .init(id: "2", text: "Email Dana the report")]
            maya.note = "An ounce is about 28 grams."
        case "rest": button = true
        case "listening":
            button = true
            mic.on = true
            mic.level = 0.6
            mic.words = "open chrome and play the most viewed Sidemen video"
        case "type":
            button = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.orb.openTypeBox("") }
        case "busy":
            button = true
            maya.steps = steps
            maya.busy = true
        case "said":
            button = true
            tell("Done. The video is playing in Chrome.")
        case "done":
            maya.request = "Put a dentist visit in my calendar for Friday at 10"
            maya.steps = steps.map { Step(id: $0.id, title: $0.title, state: "done") }
            maya.answer = "Done. **Dentist** is in your calendar on Friday, 9 January, from 10:00 to 10:30."
        case "pay", "needs":
            maya.request = "Order the same coffee as last week"
            maya.steps = [Step(id: "1", title: "Open the shop in Chrome", state: "done"), Step(id: "2", title: "Add “House blend, 250 g”", state: "done")]
            maya.busy = true
            button = true
            maya.cards = [Card(id: "c", kind: "bridge", title: "Pay · ₹499 · Coffee shop", detail: "Press “Place order” in Chrome", hold: true, money: true)]
        case "question":
            maya.request = "Message Dana that I’m late"
            maya.busy = true
            button = true
            maya.cards = [Card(id: "c", kind: "question", title: "Which Dana?", detail: "", hold: false, money: false, fields: [.init(key: "a", title: "", type: "choice", options: [.init(value: "1", title: "Dana Lee", description: "Messages, yesterday"), .init(value: "2", title: "Dana Roy", description: "WhatsApp")], required: true)])]
        case "held":
            button = true
            maya.request = "Play something calm"
            maya.held = maya.request
        case "settings": maya.page = .settings
        case "models":
            maya.here = [.init(name: "Ollama", url: "http://127.0.0.1:11434/v1", models: ["qwen3:8b", "llama3.2:3b"])]
            maya.page = .models
        case "welcome": maya.page = .welcome
        default: break
        }
        orb.show()
        if !maya.cards.isEmpty || !maya.held.isEmpty, parts.first != "needs" {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.place.asked = true }
        }
        if button { arrange() } else { show() }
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
