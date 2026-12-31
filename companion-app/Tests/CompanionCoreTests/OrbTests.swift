import CoreGraphics
import XCTest
@testable import CompanionCore

/// Maya at the top (Orb): what the orb and its chip show, the same states, words and dots as the Windows Companion's
/// orb (companion-cross/src/island.js view, island.html DOT and look); Only Maya's default; where the orb goes.
final class OrbTests: XCTestCase {
    private func task(_ state: String, agent: String = "Claude", ask: String = "", title: String = "Fix the build", doing: String = "") -> AgentChat {
        AgentChat(id: UUID().uuidString, title: title, agent: agent, status: "working", ask: ask, state: state, doing: doing)
    }

    func testTheBusiestStateWins() {
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, speaking: true, working: true, tasks: [task("waiting")])).mode, .hearing)
        XCTAssertEqual(Orb.view(Orb.Input(speaking: true, working: true, tasks: [task("waiting")])).mode, .speaking)
        XCTAssertEqual(Orb.view(Orb.Input(working: true, tasks: [task("waiting"), task("paused")])).mode, .waiting)
        XCTAssertEqual(Orb.view(Orb.Input(working: true, tasks: [task("paused")])).mode, .paused)
        XCTAssertEqual(Orb.view(Orb.Input(working: true)).mode, .working)
        XCTAssertEqual(Orb.view(Orb.Input(working: true, ack: "Done")).mode, .working, "still working: no Done yet")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, muted: true, ack: "Done")).mode, .done, "Done over muted, a moment")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, ack: "  ")).mode, .ready, "no words: no Done")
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
        XCTAssertEqual(Orb.view(Orb.Input(ack: "Done")).label, "Done")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, muted: true)).label, "Muted")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true)).label, "Say “Hey Maya”")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, bare: true)).label, "Say “Maya”")
        XCTAssertEqual(Orb.view(Orb.Input(wakeOn: true, name: "Thor")).label, "Say “Hey Thor”")
        XCTAssertEqual(Orb.view(Orb.Input()).label, "Click to talk")
        XCTAssertTrue(Orb.view(Orb.Input(voiceOk: false)).label.contains("Set Up Maya"))
        // A task that is done, failed or stopped is no news here.
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("done"), task("failed"), task("stopped")])).mode, .ready)
    }

    /// The look-up line (the editor's `doing`, island.js tasksNow): shown instead of "Working on it" while that task is
    /// the only one working; two at once say how many.
    func testAWorkingTaskSaysWhatItIsDoing() {
        let looking = task("working", doing: "Looking it up in docs.github.com…")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [looking])).label, "Looking it up in docs.github.com…")
        XCTAssertEqual(Orb.view(Orb.Input(working: true, tasks: [task("working", doing: "Back to Set the column width")])).label, "Back to Set the column width")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [looking, task("working")])).label, "2 tasks working")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [looking, task("queued")])).label, "2 tasks working · 1 queued")
        // A queued task's line is not shown; the count is, as island.js view says it ("Working on it · 1 queued").
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("queued", doing: "Looking it up…")])).label, "Working on it · 1 queued", "only a working task's line")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [task("working"), task("done", doing: "Looking it up…")])).label, "Working on it")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [looking, task("waiting", ask: "Allow Bash?")])).label, "Claude needs you: Allow Bash?", "a task that needs you wins")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(tasks: [looking]))).text, "Looking it up in docs.github.com…")
    }

    func testBusyMeansAStopSquare() {
        for mode in [Orb.Mode.hearing, .speaking, .working, .waiting, .paused] {
            XCTAssertTrue(Orb.View(mode: mode, label: "", level: 0, micLabel: "", open: false).busy, "\(mode)")
        }
        for mode in [Orb.Mode.ready, .done, .muted, .off] {
            XCTAssertFalse(Orb.View(mode: mode, label: "", level: 0, micLabel: "", open: false).busy, "\(mode)")
        }
    }

    /// The chip's action (island.js view open, act): a task in the editor is reachable from it; Answer when one needs
    /// you, Resume when one is paused.
    func testTheChipLeadsToTheTaskWithAnAction() {
        let waiting = Orb.view(Orb.Input(tasks: [task("waiting", ask: "Allow Bash?")]))
        XCTAssertTrue(waiting.open)
        XCTAssertEqual(waiting.act, "Answer")
        let paused = Orb.view(Orb.Input(tasks: [task("paused")]))
        XCTAssertTrue(paused.open)
        XCTAssertEqual(paused.act, "Resume")
        for tasks in [[task("working")], [task("queued")], [task("working"), task("queued")]] {
            let working = Orb.view(Orb.Input(tasks: tasks))
            XCTAssertTrue(working.open, "a task working or queued: the chip takes you to it")
            XCTAssertEqual(working.act, "", "no action word: it only goes there")
        }
        XCTAssertFalse(Orb.view(Orb.Input(working: true)).open, "a request with no task in the feed yet: nowhere to go")
        XCTAssertFalse(Orb.view(Orb.Input(speaking: true, tasks: [task("working")])).open, "talking: the chip says so, it leads nowhere")
        XCTAssertFalse(Orb.view(Orb.Input(ack: "Done")).open)

        XCTAssertEqual(Orb.chip(waiting), Orb.Chip(text: "Claude needs you: Allow Bash?", dot: 0xF59E0B, shown: true, act: "Answer", opens: true))
        XCTAssertEqual(Orb.chip(paused), Orb.Chip(text: "Paused · you took over", dot: 0xA1A1AA, shown: true, act: "Resume", opens: true))
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(tasks: [task("working")]))), Orb.Chip(text: "Working on it", dot: 0xF4F4F5, shown: true, act: "", opens: true))
        XCTAssertEqual(Orb.chip(waiting).spokenLabel, "Claude needs you: Allow Bash?. Answer in FriedLiver", "VoiceOver hears where a click goes")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(tasks: [task("working")]))).spokenLabel, "Working on it. Open in FriedLiver")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(working: true))).spokenLabel, "Working on it", "leads nowhere: only its words")
    }

    func testTheLevelIsKeptBetweenZeroAndOne() {
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, level: 3)).level, 1)
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, level: -1)).level, 0)
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, level: .nan)).level, 0)
        XCTAssertEqual(Orb.view(Orb.Input(hearing: true, level: 0.4)).level, 0.4)
        XCTAssertEqual(Orb.view(Orb.Input(level: 0.4, working: true)).level, 0, "only while she hears")
    }

    /// Each bar follows the microphone by its own weight (island.html: scale .4 + .6 × level × --w; --w .7, .85, 1, .8, .7).
    func testEachBarFollowsTheMicrophone() {
        XCTAssertEqual(Orb.barWeights, [0.7, 0.85, 1, 0.8, 0.7])
        let silent = Orb.barScales(Orb.view(Orb.Input(hearing: true, level: 0)))
        XCTAssertEqual(silent, [0.4, 0.4, 0.4, 0.4, 0.4], "silence: every bar low")
        let loud = Orb.barScales(Orb.view(Orb.Input(hearing: true, level: 1)))
        for (got, want) in zip(loud, [0.82, 0.91, 1, 0.88, 0.82]) { XCTAssertEqual(got, want, accuracy: 1e-9) }
        XCTAssertEqual(loud[2], 1, accuracy: 1e-9, "the middle bar reaches its full height")
        let half = Orb.barScales(Orb.view(Orb.Input(hearing: true, level: 0.5)))
        for (got, want) in zip(half, [0.61, 0.655, 0.7, 0.64, 0.61]) { XCTAssertEqual(got, want, accuracy: 1e-9) }
        XCTAssertTrue(half[2] > half[1] && half[1] > half[0], "per bar, not the whole group alike")
        XCTAssertEqual(Orb.barScales(Orb.view(Orb.Input(hearing: true, level: 7))), loud, "kept to the level's 0 to 1")
        XCTAssertEqual(Orb.barScales(Orb.view(Orb.Input(speaking: true))), [1, 1, 1, 1, 1], "talking: only the beat")
        XCTAssertEqual(Orb.barScales(Orb.view(Orb.Input(level: 0.9, working: true))), [1, 1, 1, 1, 1])
        XCTAssertEqual(Orb.barScales(Orb.view(Orb.Input())), [1, 1, 1, 1, 1], "resting: whole bars")
    }

    func testTheDotsAreIslandsColours() {
        XCTAssertEqual(Orb.dot(.hearing), 0x3B82F6)
        XCTAssertEqual(Orb.dot(.speaking), 0x60A5FA)
        XCTAssertEqual(Orb.dot(.working), 0xF4F4F5)
        XCTAssertEqual(Orb.dot(.waiting), 0xF59E0B)
        XCTAssertEqual(Orb.dot(.paused), 0xA1A1AA)
        XCTAssertEqual(Orb.dot(.done), 0x89EFCF)
        XCTAssertEqual(Orb.dot(.muted), 0x71717A)
        XCTAssertEqual(Orb.dot(.off), 0xE5484D)
        XCTAssertEqual(Orb.dot(.ready), 0x8B8D93)
    }

    /// Idle with nothing to say: no chip, only the bars (island.html look; the owner's issue: no "ready" chip).
    func testTheChip() {
        let idle = Orb.view(Orb.Input(wakeOn: true))
        XCTAssertEqual(Orb.chip(idle), Orb.Chip(text: "", dot: 0x8B8D93, shown: false), "idle, nothing to say: no chip")
        XCTAssertFalse(Orb.chip(Orb.view(Orb.Input())).shown, "the wake word off: none either")
        XCTAssertEqual(Orb.chip(idle, note: "Timer cancelled"), Orb.Chip(text: "Timer cancelled", dot: 0x8B8D93, shown: true), "what the character would have said")
        XCTAssertEqual(Orb.chip(idle, note: "  ").shown, false)
        let hearing = Orb.view(Orb.Input(hearing: true))
        XCTAssertEqual(Orb.chip(hearing), Orb.Chip(text: "Listening…", dot: 0x3B82F6, shown: true))
        XCTAssertEqual(Orb.chip(hearing, words: "open Notes").text, "“open Notes”")
        XCTAssertEqual(Orb.chip(hearing, words: "  ").text, "Listening…")
        XCTAssertEqual(Orb.chip(hearing, note: "Got it").text, "Listening…", "no note over what she is doing")
        let working = Orb.view(Orb.Input(working: true))
        XCTAssertEqual(Orb.chip(working, words: "open Notes"), Orb.Chip(text: "Working on it", dot: 0xF4F4F5, shown: true), "words only while she hears")
        XCTAssertEqual(Orb.chip(working, note: "Got it").text, "Working on it", "busy: what she is doing wins")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(tasks: [task("waiting", ask: "Allow Bash?")]))).text, "Claude needs you: Allow Bash?")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(wakeOn: true, muted: true))), Orb.Chip(text: "muted", dot: 0x71717A, shown: true))
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(ack: "Done"))), Orb.Chip(text: "Done", dot: 0x89EFCF, shown: true), "Done, mint")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(ack: "Done")), note: "Got it").text, "Got it", "a note before Done, as on Windows")
        XCTAssertTrue(Orb.chip(Orb.view(Orb.Input(voiceOk: false))).text.contains("Set Up Maya"))
    }

    /// VoiceOver hears what she is doing as it changes, never each word as it is heard (island.html `live`).
    func testVoiceOverHearsTheStateNotEachWord() {
        let hearing = Orb.view(Orb.Input(hearing: true))
        XCTAssertEqual(Orb.spoken(hearing, chip: Orb.chip(hearing, words: "open")), "Listening…")
        XCTAssertEqual(Orb.spoken(hearing, chip: Orb.chip(hearing, words: "open Notes and")), "Listening…", "the same line as the words grow")
        let waiting = Orb.view(Orb.Input(tasks: [task("waiting", ask: "Allow Bash?")]))
        XCTAssertEqual(Orb.spoken(waiting, chip: Orb.chip(waiting)), "Claude needs you: Allow Bash?")
        let done = Orb.view(Orb.Input(ack: "Done"))
        XCTAssertEqual(Orb.spoken(done, chip: Orb.chip(done)), "Done")
        let idle = Orb.view(Orb.Input())
        XCTAssertEqual(Orb.spoken(idle, chip: Orb.chip(idle)), "", "idle, nothing to say: nothing said")
    }

    func testTheTypeBoxsHintSaysWhereTheWordsGo() {
        XCTAssertEqual(Orb.placeholder(.ready), "Ask Maya…")
        XCTAssertEqual(Orb.placeholder(.muted), "Ask Maya…")
        XCTAssertEqual(Orb.placeholder(.done), "Ask Maya…")
        XCTAssertEqual(Orb.placeholder(.off), "Ask Maya…")
        XCTAssertEqual(Orb.placeholder(.working), "Add to it or correct it…", "mid-task: to the running request")
        XCTAssertEqual(Orb.placeholder(.waiting), "Add to it or correct it…")
        XCTAssertEqual(Orb.placeholder(.speaking), "Add to it or correct it…")
        XCTAssertEqual(Orb.placeholder(.paused), "Say how to go on…")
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
        XCTAssertEqual(face(Orb.Input(ack: "Done")), B(face: .bars, live: false, progress: false, amber: false, dim: false, done: true), "Done: still bars, mint")
        XCTAssertEqual(face(Orb.Input(ack: "Done"), onButton: true).face, .play, "idle again: a click talks")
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
        let lookingUp = Orb.view(Orb.Input(working: true, tasks: [task("working", doing: "Looking it up in docs.github.com…")]))
        let confirm = Orb.view(Orb.Input(working: true, tasks: [task("waiting", ask: "Run the tests?")]))
        let another = Orb.view(Orb.Input(working: true, tasks: [task("waiting", ask: "Allow Bash?")]))
        let hearing = Orb.view(Orb.Input(hearing: true, working: true))
        let speaking = Orb.view(Orb.Input(speaking: true))
        let paused = Orb.view(Orb.Input(tasks: [task("paused")]))
        let done = Orb.view(Orb.Input(ack: "Done"))
        func closes(_ before: Orb.View, _ now: Orb.View) -> Bool { Orb.closesTypeBox(before: before, now: now) }

        XCTAssertFalse(closes(working, stillWorking), "late progress of the same work: the box a stop opened stays")
        XCTAssertFalse(closes(working, lookingUp), "a look-up line: progress too")
        XCTAssertFalse(closes(working, working))
        XCTAssertTrue(closes(working, confirm), "a task that needs you, while she works: closes, the request shows")
        XCTAssertTrue(closes(ready, confirm))
        XCTAssertTrue(closes(confirm, another), "a different request (its words changed): closes again")
        XCTAssertFalse(closes(confirm, confirm), "the same request: the box opened under it stays")
        XCTAssertTrue(closes(working, hearing), "she starts hearing you")
        XCTAssertTrue(closes(ready, working), "a request starts")
        XCTAssertTrue(closes(done, working), "a new request after Done")
        XCTAssertTrue(closes(ready, paused))
        XCTAssertFalse(closes(hearing, working), "a stop while she heard you: the work going on does not close its box")
        XCTAssertFalse(closes(speaking, working), "a stop while she talked: the same")
        XCTAssertFalse(closes(ready, speaking), "an answer said aloud after a stop (“Stopped.”): the box stays")
        XCTAssertFalse(closes(working, speaking))
        XCTAssertFalse(closes(working, paused), "you took over in the editor: the box stays")
        XCTAssertFalse(closes(working, ready), "she is done: nothing to close for")
        XCTAssertFalse(closes(working, done), "Done: nothing to close for")
        XCTAssertFalse(closes(ready, Orb.view(Orb.Input(wakeOn: true, muted: true))))

        // The box closed by a new request shows it in the chip, in its own words and amber, with Answer.
        XCTAssertEqual(Orb.chip(confirm), Orb.Chip(text: "Claude needs you: Run the tests?", dot: 0xF59E0B, shown: true, act: "Answer", opens: true))
        XCTAssertTrue(Orb.typeBox(ready, typing: false, over: true), "idle again: the pointer opens the box, with the draft it kept")
    }

    /// Escape, the × or a line sent shut the box even under the pointer; a fresh move on the button, or leaving, opens it
    /// to the pointer again (island.html, the owner's rule).
    func testEscapeKeepsTheBoxShutUntilTheButtonIsMovedOn() {
        XCTAssertTrue(Orb.stillShut(true, over: true, onButton: true, moved: false), "the pointer at rest on the button: shut")
        XCTAssertTrue(Orb.stillShut(true, over: true, onButton: false, moved: true), "moving over the ×, the gap or the chip, not the button: shut")
        XCTAssertFalse(Orb.stillShut(true, over: true, onButton: true, moved: true), "a fresh move on the button: it opens")
        XCTAssertFalse(Orb.stillShut(true, over: false, onButton: false, moved: true), "the pointer left: the next time it comes, it opens")
        XCTAssertFalse(Orb.stillShut(false, over: true, onButton: true, moved: false), "never shut: nothing to keep shut")
        let idle = Orb.view(Orb.Input(wakeOn: true))
        let over = !Orb.stillShut(true, over: true, onButton: true, moved: false) // over her only while not shut
        XCTAssertFalse(Orb.typeBox(idle, typing: false, over: over), "after Escape under the pointer: the box is shut")
        XCTAssertFalse(Orb.closeShown(idle, typing: false, over: over))
    }

    /// Off her, the box stays a moment (crossing the gap to it), then closes (island.html LEAVE_MS, 150–200 ms).
    func testTheBoxStaysWhileThePointerCrossesTheGap() {
        let at = Date(timeIntervalSince1970: 1_000)
        XCTAssertTrue(Orb.leaveSeconds >= 0.15 && Orb.leaveSeconds <= 0.2)
        XCTAssertTrue(Orb.revealSeconds >= 0.15 && Orb.revealSeconds <= 0.2, "the box fades in within 150–200 ms")
        XCTAssertTrue(Orb.stillOver(on: true, lastOn: nil, now: at))
        XCTAssertTrue(Orb.stillOver(on: false, lastOn: at, now: at.addingTimeInterval(0.1)), "crossing the gap")
        // Just past the grace (a Date sum can land a hair under it, so not exactly on it).
        XCTAssertFalse(Orb.stillOver(on: false, lastOn: at, now: at.addingTimeInterval(Orb.leaveSeconds + 0.001)), "then it closes")
        XCTAssertFalse(Orb.stillOver(on: false, lastOn: nil, now: at), "never on her, or shut since: closed at once")
        XCTAssertFalse(Orb.stillOver(on: false, lastOn: at, now: at.addingTimeInterval(-1)), "a clock set back does not hold it open")
    }

    func testASentLineLeavesTheBoxOnlyOnceFriedLiverHasIt() {
        XCTAssertEqual(Orb.afterSend("open Notes", sent: "open Notes", ok: true), "", "written to FriedLiver: the words go")
        XCTAssertEqual(Orb.afterSend("open Notes", sent: "open Notes", ok: false), "open Notes", "not sent: the draft stays for another try")
        XCTAssertNil(Orb.afterSend("", sent: "open Notes", ok: false), "Escape or the × threw it away meanwhile: left empty")
        XCTAssertNil(Orb.afterSend("open Notes and Mail", sent: "open Notes", ok: true), "more typed since: left as it is")
    }

    /// Escape twice within 600 ms stops her, as the × does (island.html ESC_MS, key).
    func testEscapeTwiceStopsHer() {
        let at = Date(timeIntervalSince1970: 1_000)
        XCTAssertEqual(Orb.escapeSeconds, 0.6)
        XCTAssertFalse(Orb.secondEscape(firstAt: nil, now: at), "the first Escape only closes the box")
        XCTAssertTrue(Orb.secondEscape(firstAt: at, now: at.addingTimeInterval(0.2)), "again soon: she stops")
        XCTAssertTrue(Orb.secondEscape(firstAt: at, now: at.addingTimeInterval(0.599)))
        XCTAssertFalse(Orb.secondEscape(firstAt: at, now: at.addingTimeInterval(0.601)), "too late: the keyboard went back")
        XCTAssertFalse(Orb.secondEscape(firstAt: at, now: at.addingTimeInterval(-0.1)), "a clock set back does not stop her")
    }

    /// While a typed line is on its way the chip says "Sending…" until FriedLiver answers; her hearing you, a task that
    /// needs you and a paused one keep their own line (island.html sendLabel, readOnly).
    func testTheChipSaysSendingWhileALineIsOnItsWay() {
        let idle = Orb.view(Orb.Input(wakeOn: true)), working = Orb.view(Orb.Input(working: true))
        XCTAssertEqual(Orb.chip(idle, sending: true), Orb.Chip(text: "Sending…", dot: 0x8B8D93, shown: true))
        XCTAssertEqual(Orb.chip(working, sending: true), Orb.Chip(text: "Sending…", dot: 0xF4F4F5, shown: true), "mid-task, a correction on its way")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(ack: "Done")), sending: true).text, "Sending…")
        XCTAssertEqual(Orb.chip(idle, note: "Copied", sending: true).text, "Sending…", "over a note")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input(hearing: true)), words: "open Notes", sending: true).text, "“open Notes”", "she hears you: your words")
        let confirm = Orb.view(Orb.Input(tasks: [task("waiting", ask: "Run the tests?")]))
        XCTAssertEqual(Orb.chip(confirm, sending: true), Orb.chip(confirm), "a task that needs you keeps its Answer")
        let paused = Orb.view(Orb.Input(tasks: [task("paused")]))
        XCTAssertEqual(Orb.chip(paused, sending: true), Orb.chip(paused), "a paused one keeps its Resume")
        XCTAssertEqual(Orb.chip(idle, sending: false), Orb.chip(idle), "FriedLiver answered: as before")
        XCTAssertEqual(Orb.spoken(idle, chip: Orb.chip(idle, sending: true)), "Sending…", "VoiceOver hears it")
    }

    /// The orb's working ends once the answer is said (island.js workingAfter), so "Done" shows as soon as she is idle,
    /// not a reply later; the session shortcut still waits for done (VoiceSession.running).
    func testHerAnswerSaidEndsTheWorkSoDoneShowsAtOnce() {
        var working = false
        let steps: [(VoiceReply, Bool)] = [(.ready(workspace: "shop"), false), (.started(agent: "Claude", text: "open the PDF"), true),
                                           (.sent(text: "in Preview", into: "turn"), true), (.notesWorking(id: "n", agent: "Claude"), true),
                                           (.said(agent: "Claude", text: "Done. The PDF is open."), false), (.done, false),
                                           (.sent(text: "and print it", into: "next"), true), (.stopped, false),
                                           (.started(agent: "", text: "a"), true), (.error("no"), false),
                                           (.started(agent: "", text: "b"), true), (.done, false)]
        for (reply, want) in steps {
            working = Orb.workingAfter(working, reply: reply)
            XCTAssertEqual(working, want, "\(reply)")
        }
        XCTAssertFalse(Orb.workingAfter(false, reply: .said(agent: "Pilot", text: "Pilot is listening.")), "an answer with nothing running")

        // The editor's sequence for a finished request: started, then its line said, then done (host/voiceRun.ts finished).
        let at = Date(timeIntervalSince1970: 1_000)
        var ack: Orb.Ack?
        working = false
        var session = false
        for reply in [VoiceReply.started(agent: "Claude", text: "open the PDF"), .said(agent: "Claude", text: "Done. The PDF is open.")] {
            ack = Orb.ackAfter(ack, wasWorking: working, reply: reply, now: at)
            working = Orb.workingAfter(working, reply: reply)
            session = VoiceSession.running(session, after: reply)
        }
        XCTAssertTrue(session, "the session shortcut still stops the request until its done")
        let view = Orb.view(Orb.Input(working: working, ack: Orb.ackNow(ack, busy: false, now: at.addingTimeInterval(0.1)).text))
        XCTAssertEqual(view.mode, .done, "said: Done shows right away, before the done reply")
        XCTAssertEqual(view.label, "Done")
        XCTAssertEqual(Orb.ackAfter(ack, wasWorking: working, reply: .done, now: at.addingTimeInterval(0.2)), ack, "then done: the same Done")
    }

    /// Under the pointer the box opens for a correction or a follow-up while she works, waits, is paused or talks; never
    /// while she hears you (island.html look).
    func testTheTypeBoxAndTheClose() {
        let idle = Orb.view(Orb.Input(wakeOn: true)), working = Orb.view(Orb.Input(working: true))
        XCTAssertFalse(Orb.typeBox(idle, typing: false, over: false), "resting: only the bars")
        XCTAssertTrue(Orb.typeBox(idle, typing: false, over: true), "under the pointer while she is idle")
        XCTAssertTrue(Orb.typeBox(working, typing: false, over: true), "while she works: for a correction or a follow-up")
        XCTAssertTrue(Orb.typeBox(Orb.view(Orb.Input(tasks: [task("waiting")])), typing: false, over: true), "while one waits")
        XCTAssertTrue(Orb.typeBox(Orb.view(Orb.Input(tasks: [task("paused")])), typing: false, over: true), "paused: how to go on")
        XCTAssertTrue(Orb.typeBox(Orb.view(Orb.Input(speaking: true)), typing: false, over: true), "while she talks")
        XCTAssertFalse(Orb.typeBox(Orb.view(Orb.Input(hearing: true)), typing: false, over: true), "never while she hears you: the chip has your words")
        XCTAssertFalse(Orb.typeBox(Orb.view(Orb.Input(hearing: true)), typing: true, over: false))
        XCTAssertFalse(Orb.typeBox(working, typing: false, over: false), "busy, the pointer away: the chip says what she does")
        XCTAssertTrue(Orb.typeBox(working, typing: true, over: false), "after a stop, typing")
        XCTAssertTrue(Orb.typeBox(Orb.view(Orb.Input(wakeOn: true, muted: true)), typing: false, over: true))
        XCTAssertFalse(Orb.closeShown(idle, typing: false, over: false), "idle: no ×")
        XCTAssertFalse(Orb.closeShown(Orb.view(Orb.Input(ack: "Done")), typing: false, over: false), "Done is idle: no ×")
        XCTAssertTrue(Orb.closeShown(idle, typing: false, over: true))
        XCTAssertTrue(Orb.closeShown(working, typing: false, over: false))
        XCTAssertTrue(Orb.closeShown(idle, typing: true, over: false))
    }

    /// "Done" a moment once she is idle after a request ran and was answered or done (island.js ackAfter, ackNow).
    func testDoneIsSaidAMomentOnceSheIsIdle() {
        let at = Date(timeIntervalSince1970: 1_000)
        func gone(_ now: (ack: Orb.Ack?, text: String)) -> Bool { now.ack == nil && now.text.isEmpty }
        XCTAssertEqual(Orb.ackAfter(nil, wasWorking: true, reply: .said(agent: "Claude", text: "Done. The PDF is open."), now: at), Orb.Ack(at: at))
        XCTAssertNil(Orb.ackAfter(nil, wasWorking: false, reply: .said(agent: "Pilot", text: "Pilot is listening."), now: at), "an answer with nothing running: no Done")
        XCTAssertEqual(Orb.ackAfter(nil, wasWorking: false, reply: .done, now: at), Orb.Ack(at: at), "the turn is done")
        // An answer that says something was not done, and the done after it: no "Done" of ours.
        let line = #"{"v":1,"type":"said","agent":"Claude","text":"I couldn't set the lamp.","undone":true}"#
        XCTAssertTrue(VoiceWire.extra(line).undone)
        XCTAssertNil(Orb.ackAfter(nil, wasWorking: true, reply: VoiceWire.reply(line)!, undone: true, now: at))
        XCTAssertNil(Orb.ackAfter(nil, wasWorking: false, reply: .done, undone: VoiceWire.extra(#"{"v":1,"type":"done","undone":true}"#).undone, now: at))
        let working = AgentChat(id: "1:a", title: "Lamp", agent: "Claude", status: "working"), over = AgentChat(id: "1:a", title: "Lamp", agent: "Claude", status: "done", undone: true)
        XCTAssertEqual(AgentFeed.news(before: [working], after: [over]).map(\.text), ["Claude answered: Lamp"])
        XCTAssertEqual(over.mark, "· Answered")
        let a = Orb.Ack(at: at)
        XCTAssertEqual(Orb.ackAfter(a, wasWorking: false, reply: .done, now: at.addingTimeInterval(5)), a, "said, then done: one acknowledgement")
        for reply in [VoiceReply.started(agent: "Claude", text: "open"), .sent(text: "and Mail", into: "turn"), .stopped, .error("No")] {
            XCTAssertNil(Orb.ackAfter(a, wasWorking: true, reply: reply, now: at), "\(reply)")
        }
        XCTAssertEqual(Orb.ackAfter(a, wasWorking: true, reply: .ready(workspace: "x"), now: at), a, "anything else leaves it")
        XCTAssertEqual(Orb.ackAfter(a, wasWorking: true, reply: .notesWorking(id: "n", agent: "Claude"), now: at), a)
        XCTAssertEqual(Orb.Ack(at: at).text, "Done")

        XCTAssertTrue(gone(Orb.ackNow(nil, busy: false, now: at)))
        let waiting = Orb.ackNow(a, busy: true, now: at.addingTimeInterval(1))
        XCTAssertEqual(waiting.ack, a, "still saying the answer: later")
        XCTAssertEqual(waiting.text, "")
        let shown = Orb.ackNow(a, busy: false, now: at.addingTimeInterval(1))
        XCTAssertEqual(shown.text, "Done", "idle: it shows")
        XCTAssertEqual(shown.ack, Orb.Ack(at: at, shown: at.addingTimeInterval(1)))
        XCTAssertEqual(Orb.ackNow(shown.ack, busy: false, now: at.addingTimeInterval(1 + Orb.ackSeconds - 0.01)).text, "Done", "for 2.5 s")
        XCTAssertTrue(gone(Orb.ackNow(shown.ack, busy: false, now: at.addingTimeInterval(1 + Orb.ackSeconds))), "then gone")
        XCTAssertTrue(gone(Orb.ackNow(shown.ack, busy: true, now: at.addingTimeInterval(1.5))), "busy again after it showed: gone")
        XCTAssertTrue(gone(Orb.ackNow(a, busy: true, now: at.addingTimeInterval(Orb.ackWaitSeconds + 1))), "never idle within a minute: dropped")
        XCTAssertEqual(Orb.ackSeconds, 2.5)
        XCTAssertEqual(Orb.ackWaitSeconds, 60)
    }

    func testTheFirstRunNoteFitsTheChip() {
        XCTAssertEqual(Orb.introNote, "Click to talk · Set Up Maya… in the menu bar")
        XCTAssertLessThanOrEqual(Orb.introNote.count, 44, "short enough for one line of the chip (longer notes wrap to two)")
        XCTAssertEqual(Orb.chip(Orb.view(Orb.Input()), note: Orb.introNote), Orb.Chip(text: Orb.introNote, dot: 0x8B8D93, shown: true))
    }

    func testTheSetupWindowOpensClearOfTheOrb() {
        let visible = CGRect(x: 0, y: 0, width: 1440, height: 875)
        let atTop = CGRect(origin: Orb.topCentre(visible), size: CGSize(width: Orb.width, height: Orb.height))
        XCTAssertEqual(atTop, CGRect(x: 570, y: 765, width: 300, height: 106))
        let small = CGSize(width: 560, height: 600), tall = CGSize(width: 560, height: 700)
        XCTAssertEqual(Orb.setupOrigin(size: small, visible: visible, orb: nil), CGPoint(x: 440, y: 138), "no orb: centred")
        XCTAssertEqual(Orb.setupOrigin(size: small, visible: visible, orb: atTop), CGPoint(x: 440, y: 138), "centred is already clear of it")
        XCTAssertEqual(Orb.setupOrigin(size: tall, visible: visible, orb: atTop), CGPoint(x: 440, y: 53), "centred would reach the orb: just below it")
        XCTAssertEqual(Orb.setupOrigin(size: CGSize(width: 560, height: 748), visible: visible, orb: atTop), CGPoint(x: 440, y: 5), "the setup's own size")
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

    /// Kept on its screen with room under the button for the box and the chip; its see-through sides may go past the
    /// edges (island.js clampTo, with WIDTH 300, BOX 244, HEIGHT 106; macOS's y up).
    func testTheOrbIsKeptOnItsScreenWithRoomUnderIt() {
        XCTAssertEqual(Orb.width, 300)
        XCTAssertEqual(Orb.height, 106)
        XCTAssertEqual(Orb.box, 244)
        let visible = CGRect(x: 0, y: 0, width: 1440, height: 875)
        XCTAssertEqual(Orb.clampTo(CGPoint(x: 500, y: 300), visible: visible), CGPoint(x: 500, y: 300), "on the screen: where it is")
        XCTAssertEqual(Orb.clampTo(CGPoint(x: -100, y: 300), visible: visible), CGPoint(x: -28, y: 300), "the left edge: the box's edge on it")
        XCTAssertEqual(Orb.clampTo(CGPoint(x: 1400, y: 300), visible: visible), CGPoint(x: 1168, y: 300), "the right edge")
        XCTAssertEqual(Orb.clampTo(CGPoint(x: 500, y: -40), visible: visible), CGPoint(x: 500, y: 0), "the bottom: the box and the chip stay above it")
        XCTAssertEqual(Orb.clampTo(CGPoint(x: 500, y: 860), visible: visible), CGPoint(x: 500, y: 769), "the top: under the menu bar")
        XCTAssertEqual(Orb.clampTo(CGPoint(x: 500.4, y: 300.6), visible: visible), CGPoint(x: 500, y: 301), "whole points")
        let right = CGRect(x: 1440, y: 0, width: 1920, height: 1080)
        XCTAssertEqual(Orb.clampTo(CGPoint(x: 1300, y: 1000), visible: right), CGPoint(x: 1412, y: 974))

        // While it is dragged: the screen under the top of its button, else the nearest.
        let screens = [(frame: CGRect(x: 0, y: 0, width: 1440, height: 900), visible: visible), (frame: right, visible: right)]
        XCTAssertEqual(Orb.dragged(to: CGPoint(x: 300, y: 200), screens: screens, main: visible), CGPoint(x: 300, y: 200))
        XCTAssertEqual(Orb.dragged(to: CGPoint(x: 2000, y: 1100), screens: screens, main: visible), CGPoint(x: 2000, y: 974), "over the other screen's top")
        XCTAssertEqual(Orb.dragged(to: CGPoint(x: 1200, y: 200), screens: screens, main: visible), CGPoint(x: 1168, y: 200),
                       "its button still on the left screen: kept on it, only its see-through side past the edge")
        XCTAssertEqual(Orb.dragged(to: CGPoint(x: 1300, y: 200), screens: screens, main: visible), CGPoint(x: 1412, y: 200),
                       "its button over the right screen: onto that one")
        XCTAssertEqual(Orb.dragged(to: CGPoint(x: -900, y: -900), screens: screens, main: visible), CGPoint(x: -28, y: 0), "off every screen: the nearest")
        XCTAssertEqual(Orb.dragged(to: CGPoint(x: 300, y: 200), screens: [], main: visible), CGPoint(x: 300, y: 200), "no screens listed: the main one")
        XCTAssertEqual(Orb.dragged(to: CGPoint(x: CGFloat.nan, y: 0), screens: screens, main: visible), Orb.topCentre(visible))
    }

    func testWhereTheOrbGoes() {
        // macOS's coordinates: y up from the bottom of the main screen; the menu bar takes 25 points at the top.
        let main = (frame: CGRect(x: 0, y: 0, width: 1440, height: 900), visible: CGRect(x: 0, y: 0, width: 1440, height: 875))
        let right = (frame: CGRect(x: 1440, y: 0, width: 1920, height: 1080), visible: CGRect(x: 1440, y: 0, width: 1920, height: 1080))
        let screens = [main, right]
        let top = Orb.topCentre(main.visible)
        XCTAssertEqual(top, CGPoint(x: 570, y: 765), "centred under the menu bar")
        XCTAssertEqual(Orb.origin(saved: nil, screens: screens, main: main.visible), top, "never dragged: the top centre")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 100, y: 300), screens: screens, main: main.visible), CGPoint(x: 100, y: 300), "dragged: kept")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 2000, y: 500), screens: screens, main: main.visible), CGPoint(x: 2000, y: 500), "on the other screen")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: -100, y: 300), screens: screens, main: main.visible), CGPoint(x: -28, y: 300),
                       "half off the left edge: pulled onto it, only its see-through side past the edge")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 500, y: 790), screens: screens, main: main.visible), CGPoint(x: 500, y: 769), "under the menu bar, not behind it")
        XCTAssertEqual(Orb.origin(saved: CGPoint(x: 3200, y: 500), screens: screens, main: main.visible), CGPoint(x: 3088, y: 500), "the right screen's right edge")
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
