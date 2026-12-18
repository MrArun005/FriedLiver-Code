import AppKit
import WebKit

/// What the stage is handed to perform a character's move: the name the move is filed under, and the
/// character's pictures as data: URLs.
struct StageArt {
    let id: String
    let idle: String
    let run: String
}

/// Where a character performs its move: a see-through layer over one whole screen that takes no clicks.
/// The moves are the `moves.js` and `moves-*.js` files of your characters folders. They are run, in a page
/// that can draw and nothing else: it has no network, no files, and no way to call the app; the app only
/// asks it which characters have a move, and to play one.
final class StageController: NSObject, WKNavigationDelegate {
    /// A move that has not finished by now is given up on, so the character is never left out of sight.
    private static let longest: TimeInterval = 15
    /// How long the stage stays after a move, for its dust to settle.
    private static let linger: TimeInterval = 2.5
    /// A show that has not finished by now is given up on, so its stage never stays over the screen.
    private static let longestShow: TimeInterval = 30

    private let panel: NSPanel
    private let web: WKWebView
    /// The characters that have a move, by the name it is filed under.
    private(set) var moves = Set<String>()
    /// The characters whose MOVES entry has an `act`.
    private(set) var acts = Set<String>()
    /// The shows a characters folder put in `window.SHOWS`: the name to run each by, and its menu title.
    private(set) var shows: [(name: String, title: String)] = []
    /// Counts performances: the stage is only cleared away by the last one.
    private var run = 0
    /// A show has the stage: a character's move or power waits it out (it is skipped).
    private var showing = false

    override init() {
        let frame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .companion
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = true // whatever is under it is clicked as if it were not there
        let configuration = WKWebViewConfiguration()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false // a move cannot open a window
        web = WKWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: configuration)
        web.setValue(false, forKey: "drawsBackground")
        panel.contentView = web
        super.init()
        web.navigationDelegate = self
    }

    /// The stage only ever shows the one page it is handed. A move that tries to navigate away — to a URL,
    /// a file, anything but that first in-memory load — is stopped, so it cannot leave the sandbox.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = navigationAction.request.url
        decisionHandler(url == nil || url?.absoluteString == "about:blank" ? .allow : .cancel)
    }

    /// Reads the moves again: at the start, and when the characters folder changes.
    func load(_ scripts: [String]) {
        moves = []
        acts = []
        shows = []
        // The powers come with the app and are always there, moves or no moves.
        web.loadHTMLString(StagePage.html(scripts + [StagePage.powers].compactMap { $0 }), baseURL: nil)
    }

    /// Draws a character's power around it where it rests at `rest`, over `screen`; `done` when it is over.
    func power(_ kind: String, rest: NSRect, on screen: NSRect, done: @escaping () -> Void = {}) {
        guard !showing else { return done() }
        run += 1
        let mine = run
        panel.setFrame(screen, display: true)
        panel.showOnEverySpace()
        var over = false
        let finish = { [weak self] in
            guard !over else { return }
            over = true
            done()
            // Unless a move or another power has taken the stage since.
            if let self, self.run == mine { self.panel.orderOut(nil) }
        }
        let place: [String: Any] = [
            "x": rest.minX - screen.minX, "feet": screen.maxY - rest.minY, "size": rest.width, "w": screen.width,
            "toward": rest.midX > screen.midX ? -1 : 1,
        ]
        web.callAsyncJavaScript("return await power(kind, o)", arguments: ["kind": kind, "o": place], in: nil, in: .page) { _ in finish() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 6, execute: finish)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        web.evaluateJavaScript("Object.keys(window.MOVES || {})") { [weak self] result, _ in
            self?.moves = Set(result as? [String] ?? [])
        }
        web.evaluateJavaScript("Object.keys(window.MOVES || {}).filter(k => window.MOVES[k].act)") { [weak self] result, _ in
            self?.acts = Set(result as? [String] ?? [])
        }
        web.evaluateJavaScript("Object.entries(window.SHOWS || {}).filter(([, s]) => s && s.run).map(([k, s]) => [k, String(s.title || k)])") { [weak self] result, _ in
            self?.shows = (result as? [[String]] ?? []).compactMap { $0.count == 2 ? ($0[0], $0[1]) : nil }
        }
    }

    /// Plays `phase` ("enter" or "exit") for the character whose own window rests at `rest`, over `screen`.
    /// `done` is called once, when the move is over or has been given up on.
    func perform(_ phase: String, art: StageArt, rest: NSRect, on screen: NSRect, done: @escaping () -> Void) {
        guard !showing else { return done() }
        run += 1
        panel.setFrame(screen, display: true)
        panel.showOnEverySpace()
        var over = false
        let finish = {
            guard !over else { return }
            over = true
            done()
        }
        // The page measures from its top left; the screen from its bottom left.
        let place: [String: Any] = [
            "id": art.id, "idle": art.idle, "run": art.run,
            "x": rest.minX - screen.minX, "bottom": screen.maxY - rest.minY, "size": rest.width, "w": screen.width,
        ]
        web.callAsyncJavaScript("return await perform(phase, o)", arguments: ["phase": phase, "o": place], in: nil, in: .page) { _ in finish() }
        DispatchQueue.main.asyncAfter(deadline: .now() + StageController.longest, execute: finish)
    }

    /// Runs the show `name` from a characters folder's `window.SHOWS` over `screen`, handing it `cast`.
    func show(_ name: String, cast: [StageArt], on screen: NSRect) {
        guard !showing else { return }
        showing = true
        run += 1
        let mine = run
        panel.setFrame(screen, display: true)
        panel.showOnEverySpace()
        let list = cast.map { ["id": $0.id, "idle": $0.idle, "run": $0.run] }
        var over = false
        let finish = { [weak self] in
            guard !over, let self else { return }
            over = true
            DispatchQueue.main.asyncAfter(deadline: .now() + StageController.linger) {
                self.showing = false
                guard self.run == mine else { return }
                self.web.evaluateJavaScript("leave(); layer.replaceChildren()") // whatever a show left, or one given up on
                self.panel.orderOut(nil)
            }
        }
        web.callAsyncJavaScript("return await show(name, cast, w)", arguments: ["name": name, "cast": list, "w": screen.width], in: nil, in: .page) { _ in finish() }
        DispatchQueue.main.asyncAfter(deadline: .now() + StageController.longestShow, execute: finish)
    }

    /// The real character is back: the stage's copy of it goes now, the stage itself once the dust has settled.
    func leave() {
        guard !showing else { return } // a move skipped for a show: the show's own end clears the stage
        web.evaluateJavaScript("leave()")
        let mine = run
        DispatchQueue.main.asyncAfter(deadline: .now() + StageController.linger) { [weak self] in
            guard let self, self.run == mine else { return }
            self.panel.orderOut(nil)
        }
    }
}

enum StagePage {
    /// The powers' drawing code: in the app's Resources, or beside the sources when run with `swift run`.
    static let powers: String? = {
        let places = [
            Bundle.main.resourceURL?.appendingPathComponent("powers.js"),
            URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("companion-cross/src/powers.js"),
        ]
        for case let file? in places {
            if let text = try? String(contentsOf: file, encoding: .utf8) { return text }
        }
        return nil
    }()

    /// The page the moves run in. Its policy lets it show pictures handed to it and draw; it cannot fetch,
    /// load or open anything.
    static func html(_ scripts: [String]) -> String {
        // A script's text must not end its own tag early.
        let tags = scripts.map { script in
            "<script>\(script.replacingOccurrences(of: "</script", with: "<\\/script", options: .caseInsensitive).replacingOccurrences(of: "<!--", with: "<\\!--"))</script>"
        }.joined(separator: "\n")
        return """
        <!doctype html><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
        <style>
        html,body{margin:0;height:100%;background:transparent;overflow:hidden;--sans:-apple-system,system-ui,sans-serif}
        #win{position:absolute;inset:0;overflow:hidden}
        #layer{position:absolute;left:0;top:0;width:100%;pointer-events:none}
        .char{position:absolute;bottom:26px;z-index:2;will-change:transform}
        .char .body{position:relative;width:100%;height:100%;transform-origin:50% 100%}
        .char .art{display:block;width:100%;height:100%;object-fit:contain;object-position:center bottom}
        /* A move's flash lights the character's corner of the screen, not all of it. */
        .mv-flash{-webkit-mask-image:radial-gradient(circle 480px at var(--cx) var(--cy),#000,transparent)}
        </style>
        <div id="win"><div id="layer"></div></div>
        \(tags)
        <script>
        const layer = document.getElementById('layer');
        let last = null;
        // A fresh <img> each time, so the picture's own animation starts from the top.
        function setArt(el, src) {
          const i = new Image();
          i.className = 'art'; i.alt = ''; i.src = src;
          el.querySelector('.body').replaceChildren(i);
        }
        function leave() {
          last?._mvKeep?.forEach((stop) => stop());
          last?.remove();
          last = null;
        }
        async function perform(phase, o) {
          if (!window.MOVES?.[o.id] || !window.playMove) return false;
          // The window was just laid over this screen: wait until the page is that wide.
          for (let i = 0; i < 90 && innerWidth !== o.w; i++) await new Promise(requestAnimationFrame);
          leave();
          // The moves take the ground to be 26px above the layer's bottom: put it under the character's feet.
          layer.style.height = o.bottom + 26 + 'px';
          layer.style.setProperty('--cx', o.x + o.size / 2 + 'px');
          layer.style.setProperty('--cy', o.bottom - o.size / 2 + 'px');
          const el = document.createElement('div');
          el.className = 'char img';
          el.style.cssText = `left:${o.x}px;width:${o.size}px;height:${o.size}px`;
          el.innerHTML = '<div class="body"></div>';
          setArt(el, o.idle);
          layer.append(el);
          last = el;
          await playMove(phase, { el, id: o.id, img: { idle: o.idle, run: o.run }, layer, setArt });
          return true;
        }
        // A show from a characters folder: window.SHOWS[name] = { title, run({ cast, layer, setArt }) }.
        async function show(name, cast, w) {
          const s = window.SHOWS?.[name];
          if (!s?.run || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
          for (let i = 0; i < 90 && innerWidth !== w; i++) await new Promise(requestAnimationFrame);
          leave();
          layer.style.height = innerHeight + 'px';
          await s.run({ cast, layer, setArt });
          return true;
        }
        async function power(kind, o) {
          if (!window.companionPower) return false;
          for (let i = 0; i < 90 && innerWidth !== o.w; i++) await new Promise(requestAnimationFrame);
          // The layer ends at the character's feet: the power's floor.
          layer.style.height = o.feet + 'px';
          await window.companionPower(kind, { layer, x: o.x, bottom: 0, size: o.size, toward: o.toward });
          return true;
        }
        </script>
        """
    }
}
