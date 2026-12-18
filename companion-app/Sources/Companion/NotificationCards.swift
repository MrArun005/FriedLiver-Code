import AppKit
import CompanionCore

/// One notification on show.
struct Card {
    let id: Int
    let event: ClaudeEvent
    let at: Date
}

/// A panel that takes the keyboard (for a reply) without bringing Companion forward.
private final class CardsPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

/// A notification in the manner of macOS's own: a soft translucent card with the app's mark, a bold title, a
/// line of who and when, the message (click it for more), and a reply field on the card itself. The close
/// button shows at its corner while the pointer is on it.
private final class CardView: NSVisualEffectView, NSTextFieldDelegate {
    static let width: CGFloat = 360

    private let card: Card
    private let close = NSButton()
    private let field = NSTextField()
    private let send = NSButton()
    var onClose: () -> Void = {}
    var onShow: () -> Void = {}
    var onToggle: () -> Void = {}
    var onReply: (String) -> Void = { _ in }
    var onDraft: (String) -> Void = { _ in }

    init(card: Card, open: Bool, draft: String, note: String?) {
        self.card = card
        super.init(frame: .zero)
        material = .popover
        state = .active
        blendingMode = .behindWindow
        wantsLayer = true
        layer?.cornerRadius = 18
        layer?.masksToBounds = true
        layer?.borderWidth = 0.5
        layer?.borderColor = NSColor.separatorColor.cgColor

        let needs = card.event.kind == .needsYou
        let notes = card.event.session.hasPrefix("notes:")
        let pad: CGFloat = 12, textX: CGFloat = 60, textW = CardView.width - textX - 14

        // Built bottom-up: AppKit's y grows upward.
        var y: CGFloat = pad
        if let note {
            let warn = NSTextField(wrappingLabelWithString: note)
            warn.font = .systemFont(ofSize: 12)
            warn.textColor = .systemRed
            let h = ceil(warn.sizeThatFits(NSSize(width: CardView.width - 2 * pad, height: 200)).height)
            warn.frame = NSRect(x: pad, y: y, width: CardView.width - 2 * pad, height: h)
            addSubview(warn)
            y += h + 6
        }

        // The row of things to do.
        let show = NSButton(title: notes ? "Open" : "Show", target: self, action: #selector(showIt))
        show.bezelStyle = .rounded
        show.controlSize = .regular
        show.toolTip = notes ? "Open the notes" : "Bring its window forward"
        show.sizeToFit()
        show.frame.origin = NSPoint(x: CardView.width - pad - show.frame.width, y: y)
        addSubview(show)
        if needs || notes {
            // Permission is given in Claude Code itself: the card takes you there. Notes: the card opens the file.
            show.keyEquivalent = "\r"
            let later = NSButton(title: "Later", target: self, action: #selector(closeIt))
            later.bezelStyle = .rounded
            later.sizeToFit()
            later.frame.origin = NSPoint(x: show.frame.minX - 6 - later.frame.width, y: y)
            addSubview(later)
        } else {
            send.image = NSImage(systemSymbolName: "arrow.up.circle.fill", accessibilityDescription: "Send")
            send.imagePosition = .imageOnly
            send.isBordered = false
            send.contentTintColor = .controlAccentColor
            send.target = self
            send.action = #selector(sendIt)
            send.frame = NSRect(x: show.frame.minX - 6 - 26, y: y + 2, width: 26, height: 26)
            send.isEnabled = !draft.trimmingCharacters(in: .whitespaces).isEmpty
            addSubview(send)

            field.stringValue = draft
            field.placeholderString = "Reply to \(card.event.project)…"
            field.font = .systemFont(ofSize: 13)
            field.bezelStyle = .roundedBezel
            field.delegate = self
            field.target = self
            field.action = #selector(sendIt)
            field.setAccessibilityLabel("Reply to \(card.event.project)")
            field.frame = NSRect(x: pad, y: y + 3, width: send.frame.minX - 6 - pad, height: 24)
            addSubview(field)
        }
        y += 30 + 8

        // The message: a few lines, or the longer stretch when opened.
        let body = NSTextField(wrappingLabelWithString: open ? card.event.full : card.event.text)
        body.font = .systemFont(ofSize: 13)
        body.textColor = .labelColor
        body.maximumNumberOfLines = open ? 14 : 3
        body.lineBreakMode = .byWordWrapping // truncating here would hold it to a single line
        body.cell?.truncatesLastVisibleLine = true
        body.isSelectable = false
        body.toolTip = card.event.full.count > card.event.text.count ? "Click to read more" : nil
        let bodyH = min(ceil(body.sizeThatFits(NSSize(width: textW, height: 600)).height), CGFloat(open ? 14 : 3) * 17)
        body.frame = NSRect(x: textX, y: y, width: textW, height: bodyH)
        body.addGestureRecognizer(NSClickGestureRecognizer(target: self, action: #selector(toggle)))
        addSubview(body)
        y += bodyH + 1

        let sub = NSTextField(labelWithString: notes ? "FriedLiver · meeting notes" : needs ? "Claude Code · needs you" : "Claude Code · finished")
        sub.font = .systemFont(ofSize: 12)
        sub.textColor = .secondaryLabelColor
        sub.frame = NSRect(x: textX, y: y, width: textW, height: 16)
        addSubview(sub)
        y += 17

        let when = NSTextField(labelWithString: CardView.ago(card.at))
        when.font = .systemFont(ofSize: 12)
        when.textColor = .tertiaryLabelColor
        when.alignment = .right
        when.frame = NSRect(x: CardView.width - 14 - 70, y: y, width: 70, height: 16)
        addSubview(when)

        let title = NSTextField(labelWithString: card.event.project)
        title.font = .systemFont(ofSize: 13, weight: .semibold)
        title.lineBreakMode = .byTruncatingTail
        title.frame = NSRect(x: textX, y: y, width: textW - 74, height: 17)
        addSubview(title)
        y += 17 + pad

        // The mark: a burst on Claude's colour (amber while it waits on you).
        let tile = NSView(frame: NSRect(x: pad, y: y - pad - 38, width: 38, height: 38))
        tile.wantsLayer = true
        tile.layer?.cornerRadius = 9
        tile.layer?.backgroundColor = (notes ? NSColor.systemRed : needs ? NSColor.systemOrange : NSColor(calibratedRed: 0.85, green: 0.47, blue: 0.34, alpha: 1)).cgColor
        let mark = NSImageView(frame: NSRect(x: 7, y: 7, width: 24, height: 24))
        mark.image = NSImage(systemSymbolName: needs ? "exclamationmark.bubble.fill" : "sparkle", accessibilityDescription: nil)
        mark.contentTintColor = .white
        mark.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 17, weight: .semibold)
        tile.addSubview(mark)
        addSubview(tile)

        // Close, the way macOS shows it: at the corner, while the pointer is on the card.
        close.image = NSImage(systemSymbolName: "xmark.circle.fill", accessibilityDescription: "Close")
        close.imagePosition = .imageOnly
        close.isBordered = false
        close.contentTintColor = .secondaryLabelColor
        close.target = self
        close.action = #selector(closeIt)
        close.frame = NSRect(x: 4, y: y - 22, width: 18, height: 18)
        close.isHidden = true
        close.toolTip = "Close"
        addSubview(close)

        frame = NSRect(x: 0, y: 0, width: CardView.width, height: y)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    static func ago(_ date: Date) -> String {
        let seconds = Int(Date().timeIntervalSince(date))
        if seconds < 50 { return "now" }
        let minutes = (seconds + 30) / 60
        return minutes < 60 ? "\(minutes)m ago" : "\((minutes + 30) / 60)h ago"
    }

    var id: Int { card.id }

    func takeKeyboard() {
        window?.makeFirstResponder(field)
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
    }

    override func mouseEntered(with event: NSEvent) { close.isHidden = false }
    override func mouseExited(with event: NSEvent) { close.isHidden = true }

    func controlTextDidChange(_ note: Notification) {
        send.isEnabled = !field.stringValue.trimmingCharacters(in: .whitespaces).isEmpty
        onDraft(field.stringValue)
    }

    @objc private func sendIt() {
        guard Reach.prompt(field.stringValue) != nil else { return }
        field.isEnabled = false
        send.isEnabled = false
        onReply(field.stringValue)
    }

    @objc private func showIt() { onShow() }
    @objc private func closeIt() { onClose() }
    @objc private func toggle() { onToggle() }
}

/// The notifications, held up over the character's head and built like the system's own: the newest is the
/// lowest, nearest the character. They follow the character when it is moved.
final class CardsController {
    private static let shown = 3
    private let panel: CardsPanel
    private var cards: [Card] = []
    private var next = 1
    private var drafts: [Int: String] = [:]
    private var opened = Set<Int>()
    private var notes: [Int: String] = [:]
    /// Each notification clears itself after this long, so the character is not held still by one left on screen.
    var life: TimeInterval = 5 { didSet { timers.keys.forEach(scheduleDismiss) } } // cards up now get the new time too
    private var timers: [Int: Timer] = [:]

    /// A reply typed on a card: the event it answers, the text, and what to call with an error (nil when sent).
    var onReply: (ClaudeEvent, String, @escaping (String?) -> Void) -> Void = { _, _, _ in }
    var onShow: (ClaudeEvent) -> Void = { _ in }
    /// The last notification has gone.
    var onEmpty: () -> Void = {}
    /// Where the character shows, and the screen it is on: the cards stand on its head.
    var anchor: () -> (frame: NSRect, screen: NSRect)? = { nil }
    private var height: CGFloat = 0

    init() {
        panel = CardsPanel(contentRect: NSRect(x: 0, y: 0, width: CardView.width, height: 100), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .statusBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.contentView = NSView()
    }

    var isEmpty: Bool { cards.isEmpty }

    /// A chat that speaks again replaces what it said before: one notification to a chat.
    func add(_ event: ClaudeEvent) {
        if !event.session.isEmpty { cards.filter { $0.event.session == event.session }.forEach { drop($0.id) } }
        let id = next
        next += 1
        cards.append(Card(id: id, event: event, at: Date()))
        if cards.count > 12 { cards.prefix(cards.count - 12).forEach { drop($0.id) }; cards.removeFirst(cards.count - 12) }
        scheduleDismiss(id)
        draw(slideIn: true)
    }

    /// A card goes on its own once its time is up — but not while you are reading it or part-way through a reply.
    private func scheduleDismiss(_ id: Int) {
        timers[id]?.invalidate()
        let notes = cards.first { $0.id == id }?.event.session.hasPrefix("notes:") == true // a file to open: it stays a minute
        timers[id] = Timer.scheduledTimer(withTimeInterval: notes ? 60 : life, repeats: false) { [weak self] _ in
            guard let self else { return }
            self.timers[id] = nil
            guard !self.opened.contains(id), (self.drafts[id] ?? "").isEmpty else { return } // being read or answered: it stays
            self.remove(id)
        }
    }

    private func remove(_ id: Int) {
        timers.removeValue(forKey: id)?.invalidate()
        cards.removeAll { $0.id == id }
        drafts[id] = nil
        notes[id] = nil
        opened.remove(id)
        draw()
    }

    /// Forget a card without a redraw: its timer goes too.
    private func drop(_ id: Int) {
        timers.removeValue(forKey: id)?.invalidate()
        cards.removeAll { $0.id == id }
    }

    private func draw(slideIn: Bool = false, focus: Int? = nil) {
        guard let content = panel.contentView else { return }
        let typing = (panel.firstResponder as? NSView).flatMap { responder in
            content.subviews.compactMap { $0 as? CardView }.first { responder.isDescendant(of: $0) }?.id
        }
        content.subviews.forEach { $0.removeFromSuperview() }
        guard !cards.isEmpty, let screen = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame else {
            panel.orderOut(nil)
            if cards.isEmpty { onEmpty() }
            return
        }
        let showing = Array(cards.suffix(CardsController.shown)) // oldest first from the top: the newest ends up nearest the character
        var views: [NSView] = showing.map { card in
            let view = CardView(card: card, open: opened.contains(card.id), draft: drafts[card.id] ?? "", note: notes[card.id])
            view.onClose = { [weak self] in self?.remove(card.id) }
            view.onShow = { [weak self] in self?.onShow(card.event); self?.remove(card.id) }
            view.onToggle = { [weak self] in
                guard let self else { return }
                if self.opened.contains(card.id) { self.opened.remove(card.id) } else { self.opened.insert(card.id) }
                self.draw()
            }
            view.onDraft = { [weak self] text in self?.drafts[card.id] = text }
            view.onReply = { [weak self] text in
                self?.onReply(card.event, text) { error in
                    guard let self else { return }
                    if let error {
                        self.notes[card.id] = error
                        self.draw(focus: card.id)
                    } else {
                        self.remove(card.id) // the card goes with the reply
                    }
                }
            }
            return view
        }
        if cards.count > 1 {
            let hidden = cards.count - showing.count
            let clear = NSButton(title: hidden > 0 ? "\(hidden) more · Clear All" : "Clear All", target: self, action: #selector(clearAll))
            // A pill of its own colour: a plain button all but disappears over a dark desktop.
            clear.isBordered = false
            clear.font = .systemFont(ofSize: 11, weight: .medium)
            clear.contentTintColor = .secondaryLabelColor
            clear.wantsLayer = true
            clear.layer?.backgroundColor = NSColor.windowBackgroundColor.withAlphaComponent(0.92).cgColor
            clear.sizeToFit()
            clear.setFrameSize(NSSize(width: clear.frame.width + 22, height: 22))
            clear.layer?.cornerRadius = 11
            views.insert(clear, at: 0) // at the top, out of the way
        }

        let gap: CGFloat = 10
        let height = views.reduce(0) { $0 + $1.frame.height } + gap * CGFloat(views.count - 1)
        var y = height
        for view in views {
            y -= view.frame.height
            view.frame.origin = NSPoint(x: (CardView.width - view.frame.width) / (view is CardView ? 1 : 2), y: y)
            if view is CardView { view.frame.origin.x = 0 }
            content.addSubview(view)
            y -= gap
        }
        self.height = height
        let frame = restingFrame(screen)
        if slideIn, !panel.isVisible, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            // It rises out of the character.
            panel.alphaValue = 0
            panel.setFrame(frame.offsetBy(dx: 0, dy: -14), display: true)
            panel.showOnEverySpace()
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.25
                context.timingFunction = CAMediaTimingFunction(name: .easeOut)
                panel.animator().setFrame(frame, display: true)
                panel.animator().alphaValue = 1
            }
        } else {
            panel.alphaValue = 1
            panel.setFrame(frame, display: true)
            panel.showOnEverySpace()
        }
        // Whoever was typing keeps the keyboard through the redraw.
        if let id = focus ?? typing, let view = content.subviews.compactMap({ $0 as? CardView }).first(where: { $0.id == id }) {
            view.takeKeyboard()
        }
    }

    /// Over the character's head, centred on it and kept on its screen; at the top right when there is no character to stand on.
    private func restingFrame(_ fallback: NSRect) -> NSRect {
        guard let at = anchor() else {
            return NSRect(x: fallback.maxX - CardView.width - 12, y: fallback.maxY - height - 10, width: CardView.width, height: height)
        }
        let x = min(max(at.frame.midX - CardView.width / 2, at.screen.minX + 8), at.screen.maxX - CardView.width - 8)
        let y = min(at.frame.maxY + 8, at.screen.maxY - height - 8)
        return NSRect(x: x, y: y, width: CardView.width, height: height)
    }

    /// The character moved: the cards go with it.
    func follow() {
        guard panel.isVisible, let screen = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame else { return }
        panel.setFrame(restingFrame(screen), display: true)
    }

    @objc private func clearAll() {
        timers.values.forEach { $0.invalidate() }
        timers.removeAll()
        cards.removeAll()
        drafts.removeAll()
        notes.removeAll()
        opened.removeAll()
        draw()
    }
}
