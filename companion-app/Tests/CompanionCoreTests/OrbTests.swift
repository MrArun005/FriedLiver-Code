import CoreGraphics
import XCTest
@testable import CompanionCore

/// Maya at the top (Orb): what the orb and its chip show, the same states, words and dots as the Windows Companion's
/// orb (companion-cross/src/island.js view, island.html DOT); Only Maya's default; where the orb goes.
final class OrbTests: XCTestCase {
    private func task(_ state: String, agent: String = "Claude", ask: String = "", title: String = "Fix the build") -> AgentChat {
        AgentChat(id: UUID().uuidString, title: title, agent: agent, status: "working", ask: ask, state: state)
    }

    func testTheBusiestStateWins() {
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, speaking: true, working: true, tasks: [task("waiting")])).mode, .hearing)
        XCTAssertEqual(Orb.view(Orb.Input(speaking: true, working: true, tasks: [task("waiting")])).mode, .speaking)
        XCTAssertEqual(Orb.view(Orb.Input(working: true, tasks: [task("waiting"), task("paused")])).mode, .waiting)
        XCTAssertEqual(Orb.view(Orb.Input(working: true, tasks: [task("paused")])).mode, .paused)
        XCTAssertEqual(Orb.view(Orb.Input(working: true)).mode, .working)
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, muted: true)).mode, .muted)
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true)).mode, .ready)
        XCTAssertEqual(Orb.view(Orb.Input()).mode, .ready)
        XCTAssertEqual(Orb.view(Orb.Input(voiceOk: false, hearing: true)).mode, .off, "voice refused: off, whatever else")
    }

    func testTheWordsOfEachState() {
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true)).label, "Listening…")
        XCTAssertEqual(Orb.view(Orb.Input(speaking: true)).label, "Maya is talking")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("waiting", ask: "Run the tests?")])).label, "Claude needs you: Run the tests?")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("waiting")])).label, "Claude needs you: Fix the build", "no question: the task's title")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("paused")])).label, "Paused · you took over")
        XCTAssertEqual(Orb.view(Orb.Input(working: true)).label, "Working on it")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("working"), task("working")])).label, "2 tasks working")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("working"), task("queued")])).label, "2 tasks working · 1 queued")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, muted: true)).label, "Muted")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true)).label, "Say “Hey Maya”")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, bare: true)).label, "Say “Maya”")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, name: "Thor")).label, "Say “Hey Thor”")
        XCTAssertEqual(Orb.view(Orb.Input()).label, "Click to talk")
        XCTAssertTrue(Orb.view(Orb.Input(voiceOk: false)).label.contains("Set Up Maya"))
        // A task that is done, failed or stopped is no news here.
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("done"), task("failed"), task("stopped")])).mode, .ready)
    }

    func testBusyMeansAStopSquare() {
        for mode in [Orb.Mode.hearing, .speaking, .working, .waiting, .paused] {
            XCTAssertTrue(Orb.View(mode: mode, label: "", level: 0, micLabel: "", open: false).busy, "\(mode)")
        }
        for mode in [Orb.Mode.ready, .muted, .off] {
            XCTAssertFalse(Orb.View(mode: mode, label: "", level: 0, micLabel: "", open: false).busy, "\(mode)")
        }
        XCTAssertTrue(Orb.view(Orb.Input(tasks: [task("waiting")])).open, "a task that needs you: the chip opens the editor")
        XCTAssertFalse(Orb.view(Orb.Input(working: true)).open)
    }

    func testTheLevelIsKeptBetweenZeroAndOne() {
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, level: 3)).level, 1)
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, level: -1)).level, 0)
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, level: .nan)).level, 0)
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, level: 0.4)).level, 0.4)
        XCTAssertEqual(Orb.view(Orb.Input(level: 0.4, working: true)).level, 0, "only while she hears")
    }

    func testTheDotsAreIslandsColours() {
        XCTAssertEqual(Orb.dot(.hearing), 0x3B82F6)
        XCTAssertEqual(Orb.dot(.speaking), 0x60A5FA)
        XCTAssertEqual(Orb.dot(.working), 0xF4F4F5)
        XCTAssertEqual(Orb.dot(.waiting), 0xF59E0B)
        XCTAssertEqual(Orb.dot(.paused), 0xA1A1AA)
        XCTAssertEqual(Orb.dot(.muted), 0x71717A)
        XCTAssertEqual(Orb.dot(.off), 0xE5484D)
        XCTAssertEqual(Orb.dot(.ready), 0x8B8D93)
    }

    func testTheChip() {
        let idle = Orb.view(Orb.Input(wakeOn: true))
        XCTAssertEqual(Orb.chip(idle), Orb.Chip(text: "ready", dot: 0x8B8D93, shown: true), "resting: a word under the button")
        XCTAssertFalse(Orb.chip(idle, over: true).shown, "under the pointer the type box takes its place")
        XCTAssertEqual(Orb.chip(idle, note: "Timer cancelled"), Orb.Chip(text: "Timer cancelled", dot: 0x8B8D93, shown: true), "what the character would have said")
        let hearing = Orb.view(Orb.Input(hearing: true))
        XCTAssertEqual(Orb.chip(hearing), Orb.Chip(text: "Listening…", dot: 0x3B82F6, shown: true))
        XCTAssertTrue(Orb.chip(hearing, over: true).shown, "busy: it stays under the pointer too")
        XCTAssertEqual(Orb.chip(hearing, words: "open Notes").text, "“open Notes”")
        XCTAssertEqual(Orb.chip(hearing, words: "  ").text, "Listening…")
        XCTAssertEqual(Orb.chip(hearing, note: "Got it").text, "Listening…", "no note over what she is doing")
        let working = Orb.view(Orb.Input(working: true))
        XCTAssertEqual(Orb.chip(working, words: "open Notes"), Orb.Chip(text: "Working on it", dot: 0xF4F4F5, shown: true), "words only while she hears")
        XCTAssertEqual(Orb.chip(idle, note: "Got it", typing: true), Orb.Chip(text: "ready", dot: 0x8B8D93, shown: false), "typing: the box, no chip")
        XCTAssertEqual(Orb.chip(working, typing: true), Orb.Chip(text: "Working on it", dot: 0xF4F4F5, shown: false),
                       "typing after a stop: the box stands there, and the chip keeps her real state for when it closes")
        let needsYou = Orb.view(Orb.Input(working: true, tasks: [task("waiting", ask: "Allow Bash?")]))
        XCTAssertEqual(Orb.chip(needsYou, typing: true), Orb.Chip(text: "Claude needs you: Allow Bash?", dot: 0xF59E0B, shown: false),
                       "a task that needs you is never made to look idle")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(tasks: [task("waiting", ask: "Allow Bash?")]))).text, "Claude needs you: Allow Bash?")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(wakeOn: true, muted: true))), Orb.Chip(text: "muted", dot: 0x71717A, shown: true))
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input())).text, "ready", "the wake word off: ready too")
        XCTAssertTrue(Orb.chip(Orb.view(Orb.Input(voiceOk: false))).text.contains("Set Up Maya"))
    }

    func testTheVoiceButtonsFace() {
        func face(_ input: Orb.Input, typing: Bool = false, onButton: Bool = false) -> Orb.Button {
            Orb.button(Orb.view(input), typing: typing, onButton: onButton)
        }
        typealias B = Orb.Button
        XCTAssertEqual(face(Orb.Input()), B(face: .bars, live: false, progress: false, amber: false, dim: false), "resting: still bars")
        XCTAssertEqual(face(Orb.Input(), onButton: true).face, .play, "under the pointer: what a click does")
        XCTAssertEqual(face(Orb.Input(hearing: true)), B(face: .bars, live: true, progress: false, amber: false, dim: false), "listening: mint bars")
        XCTAssertEqual(face(Orb.Input(hearing: true), onButton: true), B(face: .stop, live: true, progress: false, amber: false, dim: false))
        XCTAssertEqual(face(Orb.Input(speaking: true)).face, .bars)
        XCTAssertEqual(face(Orb.Input(working: true)), B(face: .stop, live: false, progress: true, amber: false, dim: false), "working: stop and the line")
        XCTAssertEqual(face(Orb.Input(working: true), onButton: true).face, .stop)
        XCTAssertEqual(face(Orb.Input(tasks: [task("waiting")])), B(face: .stop, live: false, progress: false, amber: true, dim: false), "needs you: amber")
        XCTAssertEqual(face(Orb.Input(tasks: [task("paused")])).face, .hollowStop)
        XCTAssertEqual(face(Orb.Input(wakeOn: true, muted: true)), B(face: .play, live: false, progress: false, amber: false, dim: true))
        XCTAssertEqual(face(Orb.Input(voiceOk: false)), B(face: .play, live: false, progress: false, amber: false, dim: true))
        XCTAssertEqual(face(Orb.Input(working: true), typing: true), B(face: .bars, live: false, progress: true, amber: false, dim: false),
                       "typing: a click talks instead (no stop square), and the working line still shows")
        XCTAssertEqual(face(Orb.Input(working: true), typing: true, onButton: true).face, .play, "from the box, a click talks again")
        XCTAssertEqual(face(Orb.Input(tasks: [task("waiting")]), typing: true), B(face: .bars, live: false, progress: false, amber: true, dim: false),
                       "typing while a task needs you: still amber, never idle")
        XCTAssertEqual(face(Orb.Input(wakeOn: true, muted: true), typing: true).face, .play, "muted: the faded play, typing or not")
    }

    func testTheButtonsLabel() {
        let idle = Orb.view(Orb.Input()), working = Orb.view(Orb.Input(working: true))
        XCTAssertEqual(Orb.buttonLabel(idle, typing: false), "Talk now")
        XCTAssertEqual(Orb.buttonLabel(working, typing: false), "Stop Maya")
        XCTAssertEqual(Orb.buttonLabel(working, typing: true), "Talk instead", "from the box a click talks, busy or not")
        XCTAssertEqual(Orb.buttonLabel(idle, typing: true), "Talk instead")
    }

    /// The owner's rule (Windows' island.html; companion-cross/test/island-electron.js): a new waiting request closes the
    /// box and shows in the chip, the draft kept; late progress does not close the box a stop opened.
    func testWhatClosesTheTypeBox() {
        let ready = Orb.view(Orb.Input(wakeOn: true))
        let working = Orb.view(Orb.Input(working: true))
        let stillWorking = Orb.view(Orb.Input(tasks: [task("working"), task("working")]))
        let confirm = Orb.view(Orb.Input(working: true, tasks: [task("waiting", ask: "Run the tests?")]))
        let another = Orb.view(Orb.Input(working: true, tasks: [task("waiting", ask: "Allow Bash?")]))
        let hearing = Orb.view(Orb.Input(hearing: true, working: true))
        let speaking = Orb.view(Orb.Input(speaking: true))
        let paused = Orb.view(Orb.Input(tasks: [task("paused")]))
        func closes(_ before: Orb.View, _ now: Orb.View) -> Bool { Orb.closesTypeBox(before: before, now: now) }

        XCTAssertFalse(closes(working, stillWorking), "late progress of the same work: the box a stop opened stays")
        XCTAssertFalse(closes(working, working))
        XCTAssertTrue(closes(working, confirm), "a task that needs you, while she works: closes, the request shows")
        XCTAssertTrue(closes(ready, confirm))
        XCTAssertTrue(closes(confirm, another), "a different request (its words changed): closes again")
        XCTAssertFalse(closes(confirm, confirm), "the same request: the box opened under it stays")
        XCTAssertTrue(closes(working, hearing), "she starts hearing you")
        XCTAssertTrue(closes(ready, working), "a request starts")
        XCTAssertTrue(closes(ready, paused))
        XCTAssertFalse(closes(hearing, working), "a stop while she heard you: the work going on does not close its box")
        XCTAssertFalse(closes(speaking, working), "a stop while she talked: the same")
        XCTAssertFalse(closes(ready, speaking), "an answer said aloud after a stop (“Stopped.”): the box stays")
        XCTAssertFalse(closes(working, speaking))
        XCTAssertFalse(closes(working, paused), "you took over in the editor: the box stays")
        XCTAssertFalse(closes(working, ready), "she is done: nothing to close for")
        XCTAssertFalse(closes(ready, Orb.view(Orb.Input(wakeOn: true, muted: true))))

        // The box closed by a new request shows it in the chip, in its own words and amber.
        XCTAssertEqual(Orb.chip(confirm), Orb.Chip(text: "Claude needs you: Run the tests?", dot: 0xF59E0B, shown: true))
        XCTAssertFalse(Orb.typeBox(confirm, typing: false, over: true), "busy: under the pointer the chip, not the box")
        XCTAssertTrue(Orb.typeBox(ready, typing: false, over: true), "idle again: the pointer opens the box, with the draft it kept")
    }

    /// Escape, the × or a line sent shut the box even under the pointer; a fresh move on the button, or leaving, opens it
    /// to the pointer again (island.html, the owner's rule).
    func testEscapeKeepsTheBoxShutUntilTheButtonIsMovedOn() {
        XCTAssertTrue(Orb.stillShut(true, over: true, onButton: true, moved: false), "the pointer at rest on the button: shut")
        XCTAssertTrue(Orb.stillShut(true, over: true, onButton: false, moved: true), "moving over the × or the gap, not the button: shut")
        XCTAssertFalse(Orb.stillShut(true, over: true, onButton: true, moved: true), "a fresh move on the button: it opens")
        XCTAssertFalse(Orb.stillShut(true, over: false, onButton: false, moved: true), "the pointer left: the next time it comes, it opens")
        XCTAssertFalse(Orb.stillShut(false, over: true, onButton: true, moved: false), "never shut: nothing to keep shut")
        let idle = Orb.view(Orb.Input(wakeOn: true))
        let over = !Orb.stillShut(true, over: true, onButton: true, moved: false) // over her only while not shut
        XCTAssertFalse(Orb.typeBox(idle, typing: false, over: over), "after Escape under the pointer: the box is shut")
        XCTAssertFalse(Orb.closeShown(idle, typing: false, over: over))
    }

    func testASentLineLeavesTheBoxOnlyOnceFriedLiverHasIt() {
        XCTAssertEqual(Orb.afterSend("open Notes", sent: "open Notes", ok: true), "", "written to FriedLiver: the words go")
        XCTAssertEqual(Orb.afterSend("open Notes", sent: "open Notes", ok: false), "open Notes", "not sent: the draft stays for another try")
        XCTAssertNil(Orb.afterSend("", sent: "open Notes", ok: false), "Escape or the × threw it away meanwhile: left empty")
        XCTAssertNil(Orb.afterSend("open Notes and Mail", sent: "open Notes", ok: true), "more typed since: left as it is")
    }

    func testTheTypeBoxAndTheClose() {
        let idle = Orb.view(Orb.Input(wakeOn: true)), working = Orb.view(Orb.Input(working: true))
        XCTAssertFalse(Orb.typeBox(idle, typing: false, over: false), "resting: the chip")
        XCTAssertTrue(Orb.typeBox(idle, typing: false, over: true), "under the pointer while she is idle")
        XCTAssertFalse(Orb.typeBox(working, typing: false, over: true), "busy: the chip says what she does")
        XCTAssertTrue(Orb.typeBox(working, typing: true, over: false), "after a stop, typing")
        XCTAssertTrue(Orb.typeBox(Orb.view(Orb.Input(wakeOn: true, muted: true)), typing: false, over: true))
        XCTAssertFalse(Orb.closeShown(idle, typing: false, over: false))
        XCTAssertTrue(Orb.closeShown(idle, typing: false, over: true))
        XCTAssertTrue(Orb.closeShown(working, typing: false, over: false))
        XCTAssertTrue(Orb.closeShown(idle, typing: true, over: false))
    }

    func testTheFirstRunNoteFitsTheChip() {
        XCTAssertEqual(Orb.introNote, "Click to talk · Set Up Maya… in the menu bar")
        XCTAssertLessThanOrEqual(Orb.introNote.count, 44, "short enough for one line of the chip (longer notes wrap to two)")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input()), note: Orb.introNote), Orb.Chip(text: Orb.introNote, dot: 0x8B8D93, shown: true))
    }

    func testTheSetupWindowOpensClearOfTheOrb() {
        let visible = CGRect(x: 0, y: 0, width: 1440, height: 875)
        let atTop = CGRect(origin: Orb.topCentre(visible), size: CGSize(width: Orb.width, height: Orb.height))
        XCTAssertEqual(atTop, CGRect(x: 570, y: 787, width: 300, height: 84))
        let small = CGSize(width: 560, height: 600), tall = CGSize(width: 560, height: 700)
        XCTAssertEqual(Orb.setupOrigin(size: small, visible: visible, orb: nil), CGPoint(x: 440, y: 138), "no orb: centred")
        XCTAssertEqual(Orb.setupOrigin(size: small, visible: visible, orb: atTop), CGPoint(x: 440, y: 138), "centred is already clear of it")
        XCTAssertEqual(Orb.setupOrigin(size: tall, visible: visible, orb: atTop), CGPoint(x: 440, y: 75), "centred would reach the orb: just below it")
        XCTAssertEqual(Orb.setupOrigin(size: CGSize(width: 560, height: 748), visible: visible, orb: atTop), CGPoint(x: 440, y: 27), "the setup's own size")
        XCTAssertEqual(Orb.setupOrigin(size: CGSize(width: 560, height: 800), visible: visible, orb: atTop), CGPoint(x: 440, y: 0),
                       "no room below: as low as the screen goes")
        XCTAssertEqual(Orb.setupOrigin(size: tall, visible: visible, orb: CGRect(x: 570, y: 0, width: 300, height: 84)), CGPoint(x: 440, y: 96),
                       "dragged to the bottom: above it")
        XCTAssertEqual(Orb.setupOrigin(size: tall, visible: visible, orb: CGRect(x: 0, y: 787, width: 300, height: 84)), CGPoint(x: 440, y: 88),
                       "off to one side: centred")
        let big = CGRect(x: 0, y: 0, width: 1920, height: 1055)
        XCTAssertEqual(Orb.setupOrigin(size: CGSize(width: 560, height: 748), visible: big, orb: CGRect(origin: Orb.topCentre(big), size: atTop.size)),
                       CGPoint(x: 680, y: 154), "a larger screen: centred, under the orb")
    }

    func testVoiceIsOffOnlyWhenRefused() {
        XCTAssertTrue(Orb.voiceOk(microphone: .granted, speech: .granted))
        XCTAssertTrue(Orb.voiceOk(microphone: .notAsked, speech: .notAsked), "not asked yet: a click on play asks")
        XCTAssertFalse(Orb.voiceOk(microphone: .denied, speech: .granted))
        XCTAssertFalse(Orb.voiceOk(microphone: .granted, speech: .denied))
        XCTAssertFalse(Orb.voiceOk(microphone: .restricted, speech: .granted))
    }

    func testOnlyMayaIsOnForEveryoneUnlessTurnedOff() {
        XCTAssertTrue(Orb.onlyMaya(saved: nil), "an install from before the setting existed: on")
        XCTAssertTrue(Orb.onlyMaya(saved: true))
        XCTAssertFalse(Orb.onlyMaya(saved: false), "turned off by the person: stays off")
        let old = UserDefaults(suiteName: "orb-tests-\(UUID().uuidString)")!
        XCTAssertTrue(Orb.onlyMaya(saved: old.object(forKey: "onlyMaya") as? Bool), "read as the app reads it, from settings that never had it")
        old.set(false, forKey: "onlyMaya")
        XCTAssertFalse(Orb.onlyMaya(saved: old.object(forKey: "onlyMaya") as? Bool))
    }

    func testTheOrbSaysHeyMaya() {
        // The app gives the orb bare: false (AppDelegate.orbInput): it says "Hey Maya"; her name alone wakes her too.
        XCTAssertEqual(FirstRun.maya, "Maya")
        XCTAssertEqual(Wake.phrase(FirstRun.maya), "Hey Maya")
    }

    func testAfterAStopNothingListensAgainForThirtySeconds() {
        let at = Date(timeIntervalSince1970: 1_000)
        XCTAssertFalse(Orb.quiet(stoppedAt: nil, now: at))
        XCTAssertTrue(Orb.quiet(stoppedAt: at, now: at))
        XCTAssertTrue(Orb.quiet(stoppedAt: at, now: at.addingTimeInterval(29.9)))
        XCTAssertFalse(Orb.quiet(stoppedAt: at, now: at.addingTimeInterval(30)))
        XCTAssertFalse(Orb.quiet(stoppedAt: at, now: at.addingTimeInterval(-5)), "a clock set back does not hold her quiet")
    }

    func testWhereTheOrbGoes() {
        // macOS's coordinates: y up from the bottom of the main screen; the menu bar takes 25 points at the top.
        let main = (frame: CGRect(x: 0, y: 0, width: 1440, height: 900), visible: CGRect(x: 0, y: 0, width: 1440, height: 875))
        let right = (frame: CGRect(x: 1440, y: 0, width: 1920, height: 1080), visible: CGRect(x: 1440, y: 0, width: 1920, height: 1080))
        let screens = [main, right]
        let top = Orb.topCentre(main.visible)
        XCTAssertEqual(top, CGPoint(x: 570, y: 787), "centred under the menu bar")
        XCTAssertEqual(Orb.origin(saved: nil, screens: screens, main: main.visible), top, "never dragged: the top centre")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 100, y: 300), screens: screens, main: main.visible), CGPoint(x: 100, y: 300), "dragged: kept")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 2000, y: 500), screens: screens, main: main.visible), CGPoint(x: 2000, y: 500), "on the other screen")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: -100, y: 300), screens: screens, main: main.visible), CGPoint(x: 0, y: 300), "half off the left edge: pulled whole onto it")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 500, y: 850), screens: screens, main: main.visible), CGPoint(x: 500, y: 791), "under the menu bar, not behind it")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 3200, y: 500), screens: screens, main: main.visible), CGPoint(x: 3060, y: 500), "the right screen's right edge")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 5000, y: 5000), screens: screens, main: main.visible), top, "a screen since unplugged: back to the top")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: CGFloat.nan, y: 0), screens: screens, main: main.visible), top)
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 100, y: 300), screens: [], main: main.visible), top)
    }
}

/// The setup opens by itself (FirstRun.shouldOpen): the first launch, and whenever something talking needs is missing.
final class SetupOpensTests: XCTestCase {
    func testWhatIsMissing() {
        XCTAssertEqual(FirstRun.missing(microphone: .granted, speech: .granted, wakeOn: true, shortcut: false), [])
        XCTAssertEqual(FirstRun.missing(microphone: .granted, speech: .granted, wakeOn: false, shortcut: true), [], "the talk shortcut is a way to call her")
        XCTAssertEqual(FirstRun.missing(microphone: .granted, speech: .granted, wakeOn: false, shortcut: false), [.wayToCall])
        XCTAssertEqual(FirstRun.missing(microphone: .notAsked, speech: .denied, wakeOn: true, shortcut: true), [.microphone, .speech])
        XCTAssertEqual(FirstRun.missing(microphone: .restricted, speech: .granted, wakeOn: true, shortcut: true), [], "locked by a profile: only its administrator can change it")
        XCTAssertNil(FirstRun.missingLine([]))
        XCTAssertEqual(FirstRun.missingLine([.microphone]), "Maya still needs the microphone.")
        XCTAssertEqual(FirstRun.missingLine([.microphone, .speech, .wayToCall]), "Maya still needs the microphone, speech recognition, a way to call her (the wake word, or a talk shortcut).")
    }

    func testWhenItOpensByItself() {
        let app = ["Companion"]
        func open(done: Bool, missing: [FirstRun.Need] = [], talking: Bool = false, opened: Bool = false, demo: Bool = false, arguments: [String] = app) -> Bool {
            FirstRun.shouldOpen(done: done, arguments: arguments, missing: missing, talking: talking, openedThisLaunch: opened, demo: demo)
        }
        XCTAssertTrue(open(done: false), "the first launch")
        XCTAssertFalse(open(done: true), "set up, nothing missing: not again")
        XCTAssertTrue(open(done: true, missing: [.microphone]), "set up once, but the microphone is not allowed now")
        XCTAssertTrue(open(done: true, missing: [.wayToCall]), "the wake word off and no talk shortcut")
        XCTAssertFalse(open(done: false, opened: true), "at most once a launch")
        XCTAssertFalse(open(done: true, missing: [.speech], opened: true))
        XCTAssertFalse(open(done: false, talking: true), "never while the person is talking to her")
        XCTAssertFalse(open(done: true, missing: [.microphone], talking: true))
        XCTAssertFalse(open(done: false, demo: true), "not over a picture made for CI")
        XCTAssertFalse(open(done: false, missing: [.microphone], arguments: ["Companion", "--wake-check", "a.aiff"]), "never in the command-line checks")
    }
}
