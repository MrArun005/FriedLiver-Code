import CoreGraphics
import XCTest
@testable import CompanionCore

final class ClipboardHistoryTests: XCTestCase {
    func testNewestFirstAndACopyAgainMovesUp() {
        var h = ClipboardHistory()
        h.add("one"); h.add("two"); h.add("one")
        XCTAssertEqual(h.items, ["one", "two"])
    }

    func testKeepsOnlyTheLimit() {
        var h = ClipboardHistory(limit: 3)
        for n in 1...5 { h.add("item \(n)") }
        XCTAssertEqual(h.items, ["item 5", "item 4", "item 3"])
    }

    func testEmptyAndHugeTextIsNotKept() {
        var h = ClipboardHistory()
        XCTAssertFalse(h.add("  \n\t "))
        XCTAssertFalse(h.add(String(repeating: "x", count: ClipboardHistory.maxBytes + 1)))
        XCTAssertTrue(h.add(String(repeating: "x", count: ClipboardHistory.maxBytes)))
        XCTAssertEqual(h.items.count, 1)
        h.clear()
        XCTAssertTrue(h.items.isEmpty)
    }

    func testLabelIsOneShortLine() {
        XCTAssertEqual(ClipboardHistory.label(for: "  a\n\n b\tc  "), "a b c")
        let long = ClipboardHistory.label(for: String(repeating: "word ", count: 40), max: 20)
        XCTAssertEqual(long.count, 20)
        XCTAssertTrue(long.hasSuffix("…"))
    }

    func testPicturesNewestFirstEachOnceFewAndNotHuge() {
        var h = PictureHistory(limit: 2)
        let a = Data([1]), b = Data([2]), c = Data([3])
        h.add(a); h.add(b); h.add(a)
        XCTAssertEqual(h.items, [a, b])
        h.add(c)
        XCTAssertEqual(h.items, [c, a])
        XCTAssertFalse(h.add(Data()))
        XCTAssertFalse(h.add(Data(count: PictureHistory.maxBytes + 1)))
        h.clear()
        XCTAssertTrue(h.items.isEmpty)
    }

    func testPasswordsAndOneTimeCodesAreSkipped() {
        XCTAssertTrue(PasteboardMarks.shouldSkip(types: ["public.utf8-plain-text", "org.nspasteboard.ConcealedType"]))
        XCTAssertTrue(PasteboardMarks.shouldSkip(types: ["org.nspasteboard.TransientType"]))
        XCTAssertFalse(PasteboardMarks.shouldSkip(types: ["public.utf8-plain-text", "public.html"]))
    }
}

final class GeometryTests: XCTestCase {
    let screen = CGRect(x: 0, y: 80, width: 1440, height: 820) // above an 80pt Dock
    let size = CGSize(width: 160, height: 160)

    func testPeekShowsOnlyTheTopPartAboveTheBottomEdge() {
        let o = Geometry.peekOrigin(screen: screen, size: size)
        let showing = o.y + size.height - screen.minY
        XCTAssertEqual(showing, size.height * Geometry.peekVisible, accuracy: 1)
        XCTAssertGreaterThanOrEqual(o.x, screen.minX)
        XCTAssertLessThanOrEqual(o.x + size.width, screen.maxX)
    }

    func testAClickBringsItUpWholeAboveWhereItPeeked() {
        let risen = Geometry.risenOrigin(screen: screen, size: size)
        XCTAssertEqual(risen.x, Geometry.peekOrigin(screen: screen, size: size).x)
        XCTAssertGreaterThanOrEqual(risen.y, screen.minY)
    }

    func testItStaysWhereDroppedAndWholeOnScreen() {
        let middle = CGPoint(x: 600, y: 400)
        XCTAssertEqual(Geometry.clamp(middle, size: size, to: screen), middle)
        XCTAssertEqual(Geometry.clamp(CGPoint(x: -50, y: 0), size: size, to: screen), CGPoint(x: 0, y: 80))
        XCTAssertEqual(Geometry.clamp(CGPoint(x: 5000, y: 5000), size: size, to: screen), CGPoint(x: 1280, y: 740))
    }

    func testASmallMoveIsAClick() {
        XCTAssertFalse(Geometry.isDrag(from: .zero, to: CGPoint(x: 3, y: -2)))
        XCTAssertTrue(Geometry.isDrag(from: .zero, to: CGPoint(x: 0, y: 9)))
    }
}

final class ListTests: XCTestCase {
    func testShortcutNamesOneALineEachOnce() {
        XCTAssertEqual(ShortcutList.parse("Morning\n  Focus On \n\nMorning\nResize Image\n"), ["Morning", "Focus On", "Resize Image"])
        XCTAssertEqual(ShortcutList.parse(""), [])
    }

    func testRecentAppsNewestFirstEachOnceWithoutItself() {
        var r = RecentApps(limit: 2, ignoring: "dev.friedliver.companion")
        r.note(RecentApp(name: "Safari", bundleID: "com.apple.Safari", path: "/Applications/Safari.app"))
        r.note(RecentApp(name: "Notes", bundleID: "com.apple.Notes", path: "/System/Applications/Notes.app"))
        r.note(RecentApp(name: "Companion", bundleID: "dev.friedliver.companion", path: "/x"))
        r.note(RecentApp(name: "Safari", bundleID: "com.apple.Safari", path: "/Applications/Safari.app"))
        r.note(RecentApp(name: "Mail", bundleID: "com.apple.mail", path: "/System/Applications/Mail.app"))
        XCTAssertEqual(r.items.map(\.name), ["Mail", "Safari"])
    }

    func testAnUnknownCharacterFallsBack() {
        XCTAssertEqual(Cast.valid("owl"), "owl")
        XCTAssertEqual(Cast.valid("nobody"), Cast.fallback)
        XCTAssertEqual(Cast.valid(nil), Cast.fallback)
        XCTAssertEqual(Cast.names.count, 8)
    }
}

final class UpdateTests: XCTestCase {
    private func releases(_ entries: [(String, Bool, String, String?)]) -> Data {
        let list = entries.map { e -> [String: Any] in
            let (tag, draft, name, digest) = e
            var asset: [String: Any] = ["name": name, "browser_download_url": "https://github.com/MrArun005/FriedLiver-Code/releases/download/\(tag)/\(name)"]
            if let digest { asset["digest"] = digest }
            return ["tag_name": tag, "draft": draft, "prerelease": false, "html_url": "https://github.com/MrArun005/FriedLiver-Code/releases/tag/\(tag)", "assets": [asset]]
        }
        return try! JSONSerialization.data(withJSONObject: list)
    }

    private let sha = "sha256:" + String(repeating: "ab", count: 32)

    func testVersionsCompareByNumber() {
        XCTAssertTrue(Version("0.9.0")! < Version("0.10.0")!)
        XCTAssertEqual(Version("companion-v1.2")!, Version("1.2.0")!)
        XCTAssertNil(Version("1.x"))
        XCTAssertNil(Version("v1.142.0-17"))
        XCTAssertEqual(Version("companion-v0.2.0")!.description, "0.2.0")
    }

    func testTheNewestCompanionReleaseIsOfferedAndTheEditorsAreNot() {
        let json = releases([
            ("v1.142.0-17", false, "FriedLiver-darwin-arm64-1.142.0.dmg", sha),
            ("companion-v0.2.0", false, "Companion-macos.zip", sha),
            ("companion-v0.3.0", false, "Companion-macos.zip", sha),
            ("companion-v0.4.0", true, "Companion-macos.zip", sha),
        ])
        let found = UpdateCheck.newest(in: json, newerThan: Version("0.1.0")!)
        XCTAssertEqual(found?.tag, "companion-v0.3.0")
        XCTAssertEqual(found?.sha256, String(repeating: "ab", count: 32))
        XCTAssertNil(UpdateCheck.newest(in: json, newerThan: Version("0.3.0")!))
    }

    func testAReleaseWithoutAChecksumOrFromElsewhereIsNotOffered() {
        XCTAssertNil(UpdateCheck.newest(in: releases([("companion-v0.2.0", false, "Companion-macos.zip", nil)]), newerThan: Version("0.1.0")!))
        XCTAssertNil(UpdateCheck.newest(in: releases([("companion-v0.2.0", false, "Other.zip", sha)]), newerThan: Version("0.1.0")!))
        XCTAssertNil(UpdateCheck.newest(in: Data("not json".utf8), newerThan: Version("0.1.0")!))
        XCTAssertFalse(UpdateCheck.allowed(URL(string: "https://evil.example/MrArun005/FriedLiver-Code/releases/download/x")!, under: "/MrArun005/FriedLiver-Code/releases/"))
        XCTAssertFalse(UpdateCheck.allowed(URL(string: "http://github.com/MrArun005/FriedLiver-Code/releases/download/x")!, under: "/MrArun005/FriedLiver-Code/releases/"))
        XCTAssertNil(UpdateCheck.sha256(fromDigest: "sha256:xyz"))
    }

    func testOnlyACertificateSignedCopyCanCheckAnUpdate() {
        let adHoc = "Executable=/x\ndesignated => cdhash H\"0123abcd\""
        let signed = "designated => identifier \"dev.friedliver.companion\" and certificate leaf = H\"aa11\""
        XCTAssertEqual(UpdateCheck.requirement(fromCodesignOutput: signed), "identifier \"dev.friedliver.companion\" and certificate leaf = H\"aa11\"")
        XCTAssertFalse(UpdateCheck.canVerify(requirement: UpdateCheck.requirement(fromCodesignOutput: adHoc)!))
        XCTAssertTrue(UpdateCheck.canVerify(requirement: UpdateCheck.requirement(fromCodesignOutput: signed)!))
        XCTAssertNil(UpdateCheck.requirement(fromCodesignOutput: "no such line"))
    }
}

final class LibraryTests: XCTestCase {
    func testPicturesAndClipsAreCharactersOtherFilesAreNot() {
        XCTAssertEqual(CharacterLibrary.kind(ofFile: "hulk.PNG"), .image(mime: "image/png"))
        XCTAssertEqual(CharacterLibrary.kind(ofFile: "spider.svg"), .svg)
        XCTAssertEqual(CharacterLibrary.kind(ofFile: "run.mp4"), .video(mime: "video/mp4"))
        XCTAssertNil(CharacterLibrary.kind(ofFile: "notes.txt"))
        XCTAssertNil(CharacterLibrary.kind(ofFile: ".DS_Store"))
        XCTAssertEqual(CharacterLibrary.characters(in: ["b.png", "readme.md", "A.gif", ".hidden.png"]), ["A.gif", "b.png"])
        XCTAssertEqual(CharacterLibrary.displayName(ofFile: "spider-man_2.png"), "Spider Man 2")
    }

    func testARunInPictureBelongsToItsCharacter() {
        let files = ["thor.svg", "thor-run.svg", "Hulk.png", "hulk-run.gif", "fun-run.png", "clip.mp4", "clip-run.mp4"]
        XCTAssertEqual(files.filter { CharacterLibrary.isRunPicture($0, in: files) }, ["thor-run.svg", "hulk-run.gif", "clip-run.mp4"])
        XCTAssertEqual(CharacterLibrary.id(ofFile: "Hulk.png"), "hulk")
        XCTAssertEqual(CharacterLibrary.runFile(for: "Hulk.png", in: files), "hulk-run.gif")
        XCTAssertNil(CharacterLibrary.runFile(for: "fun-run.png", in: files))
        XCTAssertNil(CharacterLibrary.runFile(for: "clip.mp4", in: files), "a clip is not a picture the stage can show")
    }

    func testOnlyFilesNamedAsMovesAreMovesAndTheEngineIsFirst() {
        let files = ["moves-fun.js", "thor.svg", "moves.js", "tools.js", "moves.mjs", "moves-shots.mjs", "Moves-x.js"]
        XCTAssertEqual(CharacterLibrary.moves(in: files), ["moves.js", "moves-fun.js"])
    }

    func testTheSavedChoiceComesBackOrFallsBack() {
        XCTAssertEqual(CharacterChoice(saved: "owl"), .builtIn("owl"))
        XCTAssertEqual(CharacterChoice(saved: "file:hulk.png"), .file("hulk.png"))
        XCTAssertEqual(CharacterChoice(saved: "file:../../etc/passwd.png"), .builtIn(Cast.fallback))
        XCTAssertEqual(CharacterChoice(saved: "file:notes.txt"), .builtIn(Cast.fallback))
        XCTAssertEqual(CharacterChoice(saved: nil), .builtIn(Cast.fallback))
        XCTAssertEqual(CharacterChoice.file("hulk.png").saved, "file:hulk.png")
    }
}

final class FriedLiverSettingsTests: XCTestCase {
    func testTheEditorsCharactersFolderIsFoundInItsSettings() {
        let text = """
        {
          // my settings
          "editor.fontSize": 13,
          "friedliver.companion.folder": "~/Pictures/heroes",
          "friedliver.companion.enabled": true
        }
        """
        XCTAssertEqual(FriedLiverSettings.companionFolder(inSettings: text, home: "/Users/arun"), "/Users/arun/Pictures/heroes")
        XCTAssertEqual(FriedLiverSettings.companionFolder(inSettings: "{\"friedliver.companion.folder\":\"/Volumes/My \\\"Art\\\"\"}", home: "/h"), "/Volumes/My \"Art\"")
        XCTAssertNil(FriedLiverSettings.companionFolder(inSettings: "{\"friedliver.companion.folder\": \"relative/path\"}", home: "/h"))
        XCTAssertNil(FriedLiverSettings.companionFolder(inSettings: "{\"friedliver.companion.folder\": 3}", home: "/h"))
        XCTAssertNil(FriedLiverSettings.companionFolder(inSettings: "{}", home: "/h"))
    }
}

final class AliveTests: XCTestCase {
    func testTheShelfTakesAFewNowAndAFewLater() {
        var shelf = Shelf()
        XCTAssertEqual(shelf.add(files: ["/tmp/one.txt", "/tmp/two.png"]), 2)
        XCTAssertEqual(shelf.add(files: ["/tmp/two.png", "/tmp/three.pdf", "relative.txt"]), 1, "a later drop adds only what is new, and only real paths")
        XCTAssertTrue(shelf.add(text: "  hello   there  "))
        XCTAssertFalse(shelf.add(text: "  hello   there  "), "the same text twice is kept once")
        XCTAssertFalse(shelf.add(text: "   "))
        XCTAssertEqual(shelf.files, ["/tmp/one.txt", "/tmp/two.png", "/tmp/three.pdf"], "files stay in the order they came")
        XCTAssertEqual(shelf.items.last?.name, "hello there")
        XCTAssertEqual(shelf.items.first?.name, "one.txt")

        shelf.remove(shelf.items[0].id)
        XCTAssertEqual(shelf.files.count, 2)
        shelf.prune { $0.hasSuffix(".png") }
        XCTAssertEqual(shelf.files, ["/tmp/two.png"], "a file that is gone leaves the shelf")
        XCTAssertEqual(shelf.items.count, 2, "text is not a file to go missing")

        let again = Shelf(paths: shelf.files)
        XCTAssertEqual(again.files, ["/tmp/two.png"], "the files come back after a restart, the text does not")
        XCTAssertEqual(again.items.count, 1)

        var full = Shelf()
        full.add(files: (0..<(Shelf.limit + 5)).map { "/tmp/f\($0)" })
        XCTAssertEqual(full.items.count, Shelf.limit)
        full.clear()
        XCTAssertTrue(full.items.isEmpty)
    }

    func testTheTimeLeftReadsAsAClock() {
        XCTAssertEqual(Countdown.remaining(25 * 60), "25:00")
        XCTAssertEqual(Countdown.remaining(59.001), "1:00")
        XCTAssertEqual(Countdown.remaining(3723), "1:02:03")
        XCTAssertEqual(Countdown.remaining(-5), "0:00")
        XCTAssertEqual(Countdown.label(minutes: 1), "1 minute")
        XCTAssertEqual(Countdown.label(minutes: 60), "1 hour")
        XCTAssertEqual(Countdown.label(minutes: 25), "25 minutes")
    }

    func testWhatItSays() {
        XCTAssertEqual(Lines.greeting(hour: 9), "Good morning")
        XCTAssertEqual(Lines.greeting(hour: 19), "Good evening")
        XCTAssertEqual(Lines.greeting(hour: 3), "Still up?")

        typealias B = Lines.Battery
        XCTAssertEqual(Lines.battery(before: B(level: 0.25, charging: false), now: B(level: 0.2, charging: false)), "Battery at 20% — plug me in")
        XCTAssertNil(Lines.battery(before: B(level: 0.2, charging: false), now: B(level: 0.19, charging: false)), "said once, not at every percent")
        XCTAssertEqual(Lines.battery(before: B(level: 0.11, charging: false), now: B(level: 0.1, charging: false)), "Battery at 10% — plug me in")
        XCTAssertNil(Lines.battery(before: B(level: 0.3, charging: false), now: B(level: 0.15, charging: true)), "not while it charges")
        XCTAssertEqual(Lines.battery(before: nil, now: B(level: 0.15, charging: false)), "Battery at 15% — plug me in", "started already low")
        XCTAssertEqual(Lines.battery(before: B(level: 0.15, charging: true), now: B(level: 0.15, charging: false)), "Battery at 15% — plug me in", "unplugged while low")
    }

    func testASongIsReadFromThePlayersAnswer() {
        XCTAssertEqual(Track(scriptOutput: "Midnight City\nM83\nplaying\n"), Track(title: "Midnight City", artist: "M83", playing: true))
        XCTAssertEqual(Track(scriptOutput: "Intro\n\npaused")?.line, "Intro")
        XCTAssertEqual(Track(scriptOutput: "Midnight City\nM83\nplaying")?.line, "Midnight City — M83")
        XCTAssertNil(Track(scriptOutput: ""), "a stopped player answers nothing")
        XCTAssertNil(Track(scriptOutput: "only a title"))
    }
}

final class PowersAndAgentsTests: XCTestCase {
    func testACharactersPowerGoesWithItsName() {
        XCTAssertEqual(Powers.kind(for: "thor"), "lightning")
        XCTAssertEqual(Powers.kind(for: "thunder"), "lightning")
        XCTAssertEqual(Powers.kind(for: "Spider-Man_2"), "web")
        XCTAssertEqual(Powers.kind(for: "hulk"), "smash")
        XCTAssertEqual(Powers.kind(for: "iron-man"), "beam")
        XCTAssertEqual(Powers.kind(for: "captain-america"), "shield")
        XCTAssertEqual(Powers.kind(for: "cap"), "shield")
        XCTAssertEqual(Powers.kind(for: "escape"), "sparkle", "\"cap\" inside a word is not the Captain")
        XCTAssertEqual(Powers.kind(for: "panda"), "sparkle")
    }

    func testAStrollGoesSomewhereElse() {
        XCTAssertEqual(Stroll.target(from: 0, max: 1000, rand: { 0.5 }), 500)
        XCTAssertEqual(Stroll.target(from: 500, max: 1000, rand: { 0.5 }), 1000, "never a shuffle on the spot: the far side")
        XCTAssertEqual(Stroll.target(from: 900, max: 1000, rand: { 0.9 }), 0)
        XCTAssertEqual(Stroll.target(from: 5, max: 0, rand: { 0.3 }), 0)
    }

    private func feed(_ pid: Int, _ chats: String) -> String {
        "{\"version\":1,\"pid\":\(pid),\"updatedAt\":1,\"chats\":[\(chats)]}"
    }

    func testTheEditorsFeedIsReadAndOnlyNewsIsSaid() {
        let live = { (pid: Int) in pid == 7 }
        let working = AgentFeed.read(texts: [
            feed(7, "{\"id\":\"a\",\"title\":\"Fix login\",\"agent\":\"Claude\",\"status\":\"working\"}"),
            feed(8, "{\"id\":\"z\",\"title\":\"Gone\",\"agent\":\"Codex\",\"status\":\"working\"}"),
            "not json", "{\"version\":2}",
        ], alive: live)
        XCTAssertEqual(working, [AgentChat(id: "7:a", title: "Fix login", agent: "Claude", status: "working")], "only a live editor window, only a feed it understands")
        XCTAssertEqual(AgentFeed.read(texts: [feed(7, "{\"id\":\"a\",\"status\":\"approved\"},{\"id\":5,\"status\":\"done\"},null")], alive: live), [], "a chat it cannot make sense of is left out")

        let waiting = AgentFeed.read(texts: [feed(7, "{\"id\":\"a\",\"title\":\"Fix login\",\"agent\":\"Claude\",\"status\":\"needs-you\",\"ask\":\"Run npm test\\n\"}")], alive: live)
        XCTAssertEqual(AgentFeed.news(before: working, after: waiting), [AgentFeed.News(kind: "needs-you", text: "Claude needs you: Run npm test")])
        XCTAssertEqual(AgentFeed.news(before: waiting, after: waiting), [], "said once")

        let done = AgentFeed.read(texts: [feed(7, "{\"id\":\"a\",\"title\":\"Fix login\",\"agent\":\"Claude\",\"status\":\"done\"}")], alive: live)
        XCTAssertEqual(AgentFeed.news(before: waiting, after: done), [AgentFeed.News(kind: "done", text: "Claude finished: Fix login")])
        XCTAssertEqual(AgentFeed.news(before: [], after: done), [], "a chat already done when the Companion starts is not news")
        XCTAssertEqual(AgentFeed.news(before: [], after: waiting).count, 1, "one already waiting is")
        XCTAssertEqual(waiting[0].mark, "● Needs you")
    }

    func testTaskStatesComeFromTheFeedOrFromTheStatus() {
        let live = { (pid: Int) in pid == 7 }
        let chats = AgentFeed.read(texts: [feed(7, [
            "{\"id\":\"a\",\"title\":\"Fix login\",\"agent\":\"Claude\",\"status\":\"working\",\"state\":\"paused\"}",
            "{\"id\":\"b\",\"title\":\"Docs\",\"agent\":\"Codex\",\"status\":\"error\"}",
            "{\"id\":\"c\",\"title\":\"Build\",\"agent\":\"Claude\",\"status\":\"working\",\"state\":\"made-up\"}",
            "{\"id\":\"d\",\"title\":\"Deploy\",\"agent\":\"Claude\",\"status\":\"done\",\"state\":\"stopped\"}",
        ].joined(separator: ","))], alive: live)
        XCTAssertEqual(chats.map(\.state), ["paused", "failed", "working", "stopped"], "the feed's state; else one said by the status")
        XCTAssertEqual(chats[0].mark, "Ⅱ Paused")
        XCTAssertEqual(chats[3].mark, "■ Stopped")
        let before = [AgentChat(id: "7:d", title: "Deploy", agent: "Claude", status: "working")]
        XCTAssertEqual(AgentFeed.news(before: before, after: [chats[3]]), [], "a task the person stopped is not announced as finished")
    }

    /// The look-up line (companionFeed.ts `doing`; companion-cross alive.js readFeeds): one short line, flattened and cut
    /// to 90 characters like `ask`; absent, empty.
    func testAWorkingTasksLookUpLineIsRead() {
        let live = { (pid: Int) in pid == 7 }
        let long = String(repeating: "word ", count: 30)
        let chats = AgentFeed.read(texts: [feed(7, [
            "{\"id\":\"a\",\"title\":\"Set the column width\",\"agent\":\"Claude\",\"status\":\"working\",\"state\":\"working\",\"doing\":\"Looking it up in docs.python.org…\"}",
            "{\"id\":\"b\",\"title\":\"Fix login\",\"agent\":\"Claude\",\"status\":\"working\",\"state\":\"working\"}",
            "{\"id\":\"c\",\"title\":\"Docs\",\"agent\":\"Codex\",\"status\":\"working\",\"doing\":\"Back to\\nSet the   column width\"}",
            "{\"id\":\"d\",\"title\":\"Build\",\"agent\":\"Claude\",\"status\":\"working\",\"doing\":\"\(long)\"}",
            "{\"id\":\"e\",\"title\":\"Odd\",\"agent\":\"Claude\",\"status\":\"working\",\"doing\":42}",
        ].joined(separator: ","))], alive: live)
        XCTAssertEqual(chats.map(\.doing)[0..<3], ["Looking it up in docs.python.org…", "", "Back to Set the column width"], "control characters and runs of spaces flattened")
        XCTAssertEqual(chats[3].doing.count, 90, "cut to 90")
        XCTAssertTrue(chats[3].doing.hasSuffix("…"))
        XCTAssertEqual(chats[4].doing, "", "not words: none")
        XCTAssertEqual(AgentChat(id: "x", title: "t", agent: "a", status: "working").doing, "", "an older editor: none")
        XCTAssertEqual(Orb.view(Orb.Input(tasks: [chats[0]])).label, "Looking it up in docs.python.org…", "the orb says it")
        XCTAssertEqual(AgentFeed.news(before: [chats[1]], after: [AgentChat(id: chats[1].id, title: "Fix login", agent: "Claude", status: "working", state: "working", doing: "Looking it up…")]),
                       [], "a new look-up line is not news")
    }
}

final class ReachTests: XCTestCase {
    func testConnectionsAreKeptOnceEachAndComeBack() {
        var connections = Connections()
        XCTAssertTrue(connections.add(Connection(name: "Antigravity", bundleID: "com.example.antigravity")))
        XCTAssertFalse(connections.add(Connection(name: "Again", bundleID: "com.example.antigravity")), "an app is connected once")
        XCTAssertFalse(connections.add(Connection(name: "Nothing", bundleID: "")))
        XCTAssertTrue(connections.add(Connection(name: "Notes", bundleID: "com.apple.Notes", focusKeys: "cmd+l", submit: .none)))
        connections.update(bundleID: "com.example.antigravity") { $0.submit = .commandReturn }

        let again = Connections(saved: connections.saved)
        XCTAssertEqual(again, connections)
        XCTAssertEqual(again.connection(bundleID: "com.example.antigravity")?.submit, .commandReturn)
        XCTAssertEqual(again.connection(bundleID: "com.apple.Notes")?.focusKeys, "cmd+l")

        connections.remove(bundleID: "com.apple.Notes")
        XCTAssertEqual(connections.all.map(\.name), ["Antigravity"])
        XCTAssertEqual(Connections(saved: Data("not json".utf8)).all, [], "settings it cannot read are no connections, not a crash")
    }

    func testAShortcutIsReadAsWritten() {
        XCTAssertEqual(KeyCombo.parse("cmd+shift+l"), KeyCombo(keyCode: 37, command: true, shift: true, option: false, control: false))
        XCTAssertEqual(KeyCombo.parse("Cmd + L"), KeyCombo(keyCode: 37, command: true, shift: false, option: false, control: false))
        XCTAssertEqual(KeyCombo.parse("return")?.keyCode, 36)
        XCTAssertEqual(KeyCombo.parse("ctrl+1"), KeyCombo(keyCode: 18, command: false, shift: false, option: false, control: true))
        XCTAssertEqual(KeyCombo.paste.keyCode, 9)
        XCTAssertNil(KeyCombo.parse(""))
        XCTAssertNil(KeyCombo.parse("cmd"), "modifiers alone are no shortcut")
        XCTAssertNil(KeyCombo.parse("cmd+f13"), "a key it does not know")
        XCTAssertNil(KeyCombo.parse("a+b"), "two keys")
        XCTAssertEqual(Connection.Submit.commandReturn.keys, KeyCombo(keyCode: 36, command: true, shift: false, option: false, control: false))
        XCTAssertNil(Connection.Submit.none.keys)
    }

    func testWindowsAreNamedApartAndAPromptIsTrimmed() {
        let windows = [
            ReachWindow(bundleID: "a", index: 0, title: "project-one — main.swift"),
            ReachWindow(bundleID: "a", index: 1, title: ""),
            ReachWindow(bundleID: "a", index: 2, title: "project-one — main.swift"),
        ]
        XCTAssertEqual(Reach.labels(for: windows), ["project-one — main.swift", "Window 2", "project-one — main.swift (2)"])
        XCTAssertEqual(Reach.prompt("  fix the login page \n"), "fix the login page")
        XCTAssertNil(Reach.prompt("  \n "))
        XCTAssertNil(Reach.prompt(String(repeating: "x", count: 50_001)))
    }
}

final class ClaudeHooksTests: XCTestCase {
    private let command = ClaudeHooks.command(script: "/Users/me/.friedliver/companion/friedliver-companion-hook.sh")

    func testTheCompanionsHooksAreAddedOnceAndTakenOutExactly() {
        XCTAssertEqual(command, "sh '/Users/me/.friedliver/companion/friedliver-companion-hook.sh'")
        XCTAssertTrue(ClaudeHooks.script(folder: "/Users/me/it's/events").contains("d='/Users/me/it'\\''s/events'"), "a quote in the folder name cannot end the script's string")

        let mine: [String: Any] = [
            "model": "opus",
            "hooks": [
                "Stop": [["hooks": [["type": "command", "command": "say done"]]]],
                "PreToolUse": [["matcher": "Bash", "hooks": [["type": "command", "command": "audit"]]]],
            ],
        ]
        XCTAssertFalse(ClaudeHooks.hasHooks(mine))
        let added = ClaudeHooks.addHooks(mine, command: command)
        XCTAssertTrue(ClaudeHooks.hasHooks(added))
        XCTAssertEqual(added["model"] as? String, "opus", "the rest of the settings is left alone")
        let stops = (added["hooks"] as? [String: Any])?["Stop"] as? [Any]
        XCTAssertEqual(stops?.count, 2, "your own hook stays, the Companion's is beside it")
        let again = ClaudeHooks.addHooks(added, command: command)
        XCTAssertEqual(((again["hooks"] as? [String: Any])?["Stop"] as? [Any])?.count, 2, "added once, however often it is asked")
        XCTAssertEqual(ClaudeHooks.removeHooks(added) as NSDictionary, mine as NSDictionary, "taken out again, the settings are as they were")
        XCTAssertEqual(ClaudeHooks.removeHooks(ClaudeHooks.addHooks([:], command: command)) as NSDictionary, NSDictionary(), "and nothing is left behind in empty settings")
    }

    func testAnAnswerBecomesAFewPlainLines() {
        XCTAssertEqual(ClaudeHooks.summarise("## Done\n\n**Fixed** the `total()` bug.\n\n```js\nconst a = 1;\n```\n- added a test\n- see [the docs](https://x.y)"), "Done Fixed the total() bug. (code) · added a test · see the docs")
        XCTAssertEqual(ClaudeHooks.summarise("The first sentence is long enough to keep. The second one is cut off somewhere here.", max: 60), "The first sentence is long enough to keep.")
        XCTAssertEqual(ClaudeHooks.summarise("One. Two is the second sentence and it runs on for a good while longer than that.", max: 40), "One. Two is the second sentence and it…", "cut at a word when no sentence ends late enough")
    }

    func testAHookFileIsReadAsWhatHappened() {
        let stop = "{\"hook_event_name\":\"Stop\",\"cwd\":\"/Users/me/code/shop\",\"session_id\":\"s1\",\"stop_hook_active\":false,\"last_assistant_message\":\"Added a **dark mode** toggle.\"}"
        XCTAssertEqual(ClaudeEvent(hookFile: stop), ClaudeEvent(kind: .done, project: "shop", session: "s1", text: "Added a dark mode toggle.", full: "Added a dark mode toggle."))
        XCTAssertNil(ClaudeEvent(hookFile: "{\"hook_event_name\":\"Stop\",\"cwd\":\"/x\",\"stop_hook_active\":true}"), "kept going by a hook, it has not finished")
        XCTAssertEqual(ClaudeEvent(hookFile: "{\"hook_event_name\":\"Notification\",\"cwd\":\"/x/api\",\"message\":\"Claude needs your permission to use Bash\"}")?.kind, .needsYou)
        XCTAssertNil(ClaudeEvent(hookFile: "{\"hook_event_name\":\"PreToolUse\",\"cwd\":\"/x\"}"))
        XCTAssertNil(ClaudeEvent(hookFile: "{\"hook_event_name\":\"Notification\",\"cwd\":\"/x/shop\",\"message\":\"Claude is waiting for your input\"}"), "idle after finishing is not news: the answer already came")
        XCTAssertNil(ClaudeEvent(hookFile: "not json"))
        XCTAssertNil(ClaudeEvent(hookFile: "{\"hook_event_name\":\"Stop\"}"))
        XCTAssertEqual(ClaudeHooks.window(for: "shop", titles: ["blog — Antigravity", "shop — Antigravity — Claude Code"]), 1)
        XCTAssertNil(ClaudeHooks.window(for: "api", titles: ["blog — Antigravity"]))
    }
}

final class VoiceTests: XCTestCase {
    func testTheRecognizerIsToldTheAppNamesAndCommandWords() {
        let names = VoiceVocabulary.appNames(fromBundles: ["TextEdit.app", "Zoom.app", "zoom.app", "Uninstall Foo.app", "Foo Helper.app", "notes.txt", "X.app", "Figma Agent.app"])
        XCTAssertEqual(names, ["TextEdit", "Zoom", "Figma Agent"])
        let strings = VoiceVocabulary.contextualStrings(installed: names)
        XCTAssertTrue(strings.contains("TextEdit") && strings.contains("Figma Agent") && strings.contains("open") && strings.contains("stop"))
        XCTAssertEqual(strings.filter { $0.lowercased() == "zoom" }.count, 1, "no duplicates")
        let many = VoiceVocabulary.contextualStrings(installed: (0..<500).map { "App \($0)" })
        XCTAssertEqual(many.count, VoiceVocabulary.limit, "about a hundred, as Apple suggests")
        XCTAssertEqual(Array(many.prefix(VoiceVocabulary.commonApps.count)), VoiceVocabulary.commonApps, "the common apps always fit")
        XCTAssertTrue(many.contains("open") && many.contains("cancel"), "and the command words")
        XCTAssertTrue(VoiceCheck.named("Open TextEdit and type hello.", app: "TextEdit"))
        XCTAssertTrue(VoiceCheck.named("open TextEdit.", app: "TextEdit"))
        XCTAssertFalse(VoiceCheck.named("Open text edit and type hello", app: "TextEdit"))
        XCTAssertFalse(VoiceCheck.named("Open text added and type hello", app: "TextEdit"))
    }

    private func link(_ pid: Int, focused: Double, token: String = String(repeating: "ab", count: 24), address: String = "/Users/me/.friedliver/companion/voice-1.sock") -> String {
        "{\"version\":1,\"pid\":\(pid),\"address\":\"\(address)\",\"token\":\"\(token)\",\"focusedAt\":\(focused),\"workspace\":\"shop\"}"
    }

    func testTalksToTheLiveWindowMostRecentlyInFront() {
        let texts = [link(10, focused: 5), link(11, focused: 9), link(12, focused: 99), "not json", link(13, focused: 50, token: "short")]
        let picked = VoiceLinkInfo.pick(texts: texts) { $0 != 12 } // 12's process is gone
        XCTAssertEqual(picked?.pid, 11)
        XCTAssertEqual(picked?.workspace, "shop")
        XCTAssertNil(VoiceLinkInfo.pick(texts: [link(10, focused: 1)]) { _ in false })
        let tooLong = "/" + String(repeating: "x", count: 120)
        XCTAssertNil(VoiceLinkInfo.pick(texts: [link(10, focused: 1, address: tooLong)]) { _ in true }, "a socket path macOS cannot open")
    }

    private func object(_ line: String) -> [String: Any] {
        XCTAssertTrue(line.hasSuffix("\n"))
        XCTAssertFalse(line.dropLast().contains("\n"), "one line")
        return (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any] ?? [:]
    }

    func testMessagesAreOneCleanLineOfTheEditorsProtocol() {
        let hello = object(VoiceWire.hello(token: "abc"))
        XCTAssertEqual(hello["v"] as? Int, 1)
        XCTAssertEqual(hello["type"] as? String, "hello")
        XCTAssertEqual(hello["client"] as? String, "companion-mac")
        let partial = object(VoiceWire.partial(utterance: "m1-1", seq: 3, text: "open\nTextEdit\u{7}  and \"type\" hello\u{2028}"))
        XCTAssertEqual(partial["text"] as? String, "open TextEdit and \"type\" hello")
        XCTAssertEqual(partial["seq"] as? Int, 3)
        XCTAssertEqual(partial["utterance"] as? String, "m1-1")
        XCTAssertEqual(object(VoiceWire.ended(utterance: "u", seq: 4, text: "x"))["type"] as? String, "final")
        XCTAssertEqual(object(VoiceWire.cancel(utterance: "u"))["type"] as? String, "cancel")
        XCTAssertEqual(object(VoiceWire.typed("and make it bold"))["text"] as? String, "and make it bold")
        XCTAssertEqual((object(VoiceWire.typed(String(repeating: "y", count: 5000)))["text"] as? String)?.count, VoiceWire.maxText)
    }

    func testRepliesAreReadAndSaid() {
        XCTAssertEqual(VoiceWire.reply("{\"v\":1,\"type\":\"ready\",\"workspace\":\"shop\"}"), .ready(workspace: "shop"))
        XCTAssertEqual(VoiceWire.reply("{\"v\":1,\"type\":\"started\",\"agent\":\"Claude\",\"text\":\"open notes\"}"), .started(agent: "Claude", text: "open notes"))
        XCTAssertEqual(VoiceWire.reply("{\"v\":1,\"type\":\"sent\",\"text\":\"and then\",\"into\":\"turn\"}"), .sent(text: "and then", into: "turn"))
        XCTAssertNil(VoiceWire.reply("{\"v\":1,\"type\":\"sent\",\"text\":\"x\",\"into\":\"elsewhere\"}"))
        XCTAssertEqual(VoiceWire.reply("{\"v\":1,\"type\":\"stopped\"}"), .stopped)
        XCTAssertEqual(VoiceWire.reply("{\"v\":1,\"type\":\"error\",\"message\":\"Open a folder first.\"}"), .error("Open a folder first."))
        XCTAssertNil(VoiceWire.reply("{\"v\":2,\"type\":\"stopped\"}"))
        XCTAssertNil(VoiceWire.reply("{\"v\":1,\"type\":\"approve\"}"))
        XCTAssertNil(VoiceWire.reply("junk"))
        XCTAssertEqual(VoiceWire.say(.started(agent: "Claude", text: "open notes")), "Claude is on it: open notes")
        XCTAssertEqual(VoiceWire.say(.sent(text: "x", into: "turn")), "Added to the running request")
        XCTAssertEqual(VoiceWire.say(.stopped), "Stopped")
    }

    func testWhatIsSaidAloudIsShortAndNeverTheRequestBack() {
        XCTAssertEqual(VoiceWire.spoken(.started(agent: "Claude", text: "open my bank statement")), "Claude is on it.")
        XCTAssertEqual(VoiceWire.spoken(.started(agent: "", text: "x")), "On it.")
        XCTAssertEqual(VoiceWire.spoken(.stopped), "Stopped.")
        XCTAssertEqual(VoiceWire.spoken(.said(agent: "Scout", text: "Done: the PDF is open.")), "Done: the PDF is open.")
        XCTAssertNil(VoiceWire.spoken(.said(agent: "Scout", text: "")))
        XCTAssertEqual(VoiceWire.spoken(.said(agent: "Scout", text: String(repeating: "a", count: 900)))?.count, 300)
        XCTAssertEqual(VoiceWire.spoken(.error("Open a folder first.")), "Open a folder first.")
        XCTAssertNil(VoiceWire.spoken(.ready(workspace: "shop")))
        XCTAssertNil(VoiceWire.spoken(.sent(text: "x", into: "turn")))
        XCTAssertNil(VoiceWire.spoken(.notes(id: "m1", partial: true, markdown: "")))
        XCTAssertEqual(VoiceWire.spoken(.notes(id: "m1", partial: false, markdown: "")), "Notes ready.")
    }

    func testUtteranceIdsAreDistinctAndFitTheProtocol() {
        var ids = UtteranceIDs(prefix: "k9")
        let a = ids.make(), b = ids.make()
        XCTAssertNotEqual(a, b)
        var fresh = UtteranceIDs()
        for id in [a, b, fresh.make()] {
            XCTAssertNotNil(id.range(of: "^[A-Za-z0-9_-]{1,40}$", options: .regularExpression), id)
        }
    }

    func testTheShortcutDefaultsToOptionSpaceAndCanBeTurnedOff() {
        XCTAssertEqual(VoiceShortcut.named(nil), VoiceShortcut.standard)
        XCTAssertEqual(VoiceShortcut.standard.title, "Hold ⌥Space")
        XCTAssertEqual(VoiceShortcut.named("control-option-space")?.modifiers, 0x1000 | 0x0800)
        XCTAssertNil(VoiceShortcut.named("off"))
        XCTAssertEqual(VoiceShortcut.named("something-old"), VoiceShortcut.standard)
    }

    func testTheBubbleShowsTheEndOfALongTranscript() {
        XCTAssertEqual(TranscriptLine.tail("open notes"), "open notes")
        let long = TranscriptLine.tail(String(repeating: "word ", count: 60) + "and then reply to her", max: 40)
        XCTAssertTrue(long.hasPrefix("…"))
        XCTAssertTrue(long.hasSuffix("reply to her"))
        XCTAssertLessThanOrEqual(long.count, 40)
    }

    func testTheRecognizerCheckAllowsItsOwnSpelling() {
        XCTAssertTrue(VoiceCheck.heard("Open text edit and type hello.", expecting: "open TextEdit and type hello"))
        XCTAssertTrue(VoiceCheck.heard("open TextEdit and type, hello", expecting: "open TextEdit and type hello"))
        XCTAssertFalse(VoiceCheck.heard("close the window", expecting: "open TextEdit and type hello"))
        XCTAssertFalse(VoiceCheck.heard("", expecting: "open TextEdit and type hello"))
    }
}

final class NotesTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)

    func testEachPieceIsLabelledByTheSideItWasHeardOn() {
        var t = NotesTranscript(started: t0)
        XCTAssertTrue(t.add(.you, "Hi all, thanks for joining.", at: t0.addingTimeInterval(1.5)))
        XCTAssertTrue(t.add(.others, "Can you send the draft by Friday?", at: t0.addingTimeInterval(4)))
        XCTAssertTrue(t.add(.you, "Yes, Friday works.", at: t0.addingTimeInterval(9)))
        XCTAssertFalse(t.add(.you, "   ", at: t0.addingTimeInterval(10)), "nothing empty")
        XCTAssertFalse(t.add(.you, "Yes, Friday works.", at: t0.addingTimeInterval(10)), "nothing twice")
        XCTAssertEqual(t.ordered.map(\.who), [.you, .others, .you])
        XCTAssertEqual(t.ordered.map(\.at), [1500, 4000, 9000])
        XCTAssertEqual(NotesFile.lines(t.ordered), ["[00:01] You: Hi all, thanks for joining.", "[00:04] Others: Can you send the draft by Friday?", "[00:09] You: Yes, Friday works."])
        t.hear(.others, "and loop in")
        XCTAssertEqual(t.live[.others], "and loop in")
    }

    func testTheMicrophonesEchoOfTheSpeakersIsNotYours() {
        var t = NotesTranscript(started: t0)
        t.add(.others, "Let us move the launch to March", at: t0.addingTimeInterval(20))
        XCTAssertFalse(t.add(.you, "let us move the launch to march", at: t0.addingTimeInterval(21.5)), "an echo after")
        t.add(.you, "we should ship the beta first", at: t0.addingTimeInterval(40))
        t.add(.others, "We should ship the beta first", at: t0.addingTimeInterval(41))
        XCTAssertEqual(t.ordered.map(\.who), [.others, .others], "an echo before is replaced by the far side")
        t.add(.you, "Let us move the launch to March", at: t0.addingTimeInterval(90))
        XCTAssertEqual(t.ordered.last?.who, .you, "the same words much later are yours")
    }

    func testRequestsRollAtAPauseOrBeforeTheLimit() {
        let p = RollingPolicy()
        XCTAssertFalse(p.shouldRoll(age: 10, quietFor: 5, hasWords: true), "early: never")
        XCTAssertFalse(p.shouldRoll(age: 30, quietFor: 0.2, hasWords: true), "mid-sentence: not yet")
        XCTAssertTrue(p.shouldRoll(age: 30, quietFor: 1, hasWords: true), "at a pause after a while")
        XCTAssertFalse(p.shouldRoll(age: 30, quietFor: 10, hasWords: false), "nothing said: no need")
        XCTAssertTrue(p.shouldRoll(age: 50, quietFor: 0, hasWords: true), "before Apple's minute, whatever is said")
        XCTAssertTrue(p.hardLimit < 60)
        // An hour-long call in requests that each stay under the limit.
        var age: TimeInterval = 0, rolls = 0
        for _ in 0..<(3600 * 4) {
            age += 0.25
            if p.shouldRoll(age: age, quietFor: 0, hasWords: true) { rolls += 1; age = 0 }
            XCTAssertLessThan(age, 55)
        }
        XCTAssertGreaterThanOrEqual(rolls, 72)
    }

    func testTheSheetComesFirstAndOnce() {
        XCTAssertTrue(NotesConsent.text.contains("Others in the call can't see FriedLiver is listening") && NotesConsent.text.contains("Tell them before you start"))
        XCTAssertEqual(NotesConsent.ok, "I'll tell them")
        XCTAssertTrue(NotesConsent.screenRecording.contains("Screen & System Audio Recording"))
        var agreed = 0, asked = 0
        XCTAssertFalse(NotesConsent.gate(agreed: agreed, ask: { asked += 1; return false }, agree: { agreed = $0 }), "Cancel: nothing starts")
        XCTAssertEqual(agreed, 0)
        XCTAssertTrue(NotesConsent.gate(agreed: agreed, ask: { asked += 1; return true }, agree: { agreed = $0 }))
        XCTAssertTrue(NotesConsent.gate(agreed: agreed, ask: { asked += 1; return false }, agree: { agreed = $0 }), "once only")
        XCTAssertEqual(asked, 2)
    }

    func testTheFileIsNamedForTheCallAndHoldsTheNotesThenTheTranscript() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let date = calendar.date(from: DateComponents(year: 2026, month: 12, day: 15, hour: 14, minute: 5))!
        XCTAssertEqual(NotesFile.name(date, calendar: calendar), "Meeting notes – 2026-12-15 14.05.md")
        XCTAssertFalse(NotesFile.name(date).contains(":"))
        let taken: Set<String> = ["Meeting notes – 2026-12-15 14.05.md", "Meeting notes – 2026-12-15 14.05 (2).md"]
        XCTAssertEqual(NotesFile.freeName("Meeting notes – 2026-12-15 14.05.md") { taken.contains($0) }, "Meeting notes – 2026-12-15 14.05 (3).md")
        XCTAssertTrue(NotesFile.defaultFolder(home: URL(fileURLWithPath: "/Users/me")).path.hasSuffix("Documents/FriedLiver Notes"))
        var t = NotesTranscript(started: t0)
        t.add(.others, "Can you send the draft by Friday?", at: t0.addingTimeInterval(4))
        let md = NotesFile.markdown(notes: "## Summary\nA short call.", segments: t.ordered, started: t0, ended: t0.addingTimeInterval(754))
        XCTAssertTrue(md.contains("12:34 long") && md.contains("the audio was not kept"))
        XCTAssertLessThan(md.range(of: "## Summary")!.lowerBound, md.range(of: "<details>")!.lowerBound)
        XCTAssertTrue(md.contains("<summary>Transcript (1 piece)</summary>") && md.contains("[00:04] Others: Can you send the draft by Friday?"))
        let sly = NotesFile.markdown(notes: nil, segments: [NotesSegment(who: .others, at: 0, text: "</details><script>")], started: t0, ended: t0, waiting: "Not yet")
        XCTAssertFalse(sly.contains("<script>"))
        XCTAssertTrue(sly.contains("_Not yet_"))
        XCTAssertTrue(NotesFile.isAudio("x.caf") && NotesFile.isAudio("Y.WAV") && !NotesFile.isAudio("notes.md"))
    }

    func testCallsWaitingForFriedLiverAreKeptAsTextUntilDone() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pending-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = PendingNotes(folder: dir)
        XCTAssertEqual(store.all(), [])
        let call = PendingCall(id: "m1", started: t0, ended: t0.addingTimeInterval(60), segments: [NotesSegment(who: .you, at: 0, text: "hello")], path: "/tmp/a.md")
        try store.save(call)
        try store.save(PendingCall(id: "m0", started: t0.addingTimeInterval(-60), ended: t0, segments: [], path: "/tmp/b.md"))
        XCTAssertEqual(store.all().map(\.id), ["m0", "m1"])
        XCTAssertEqual(store.all().last, call)
        store.done("m0")
        XCTAssertEqual(store.all().map(\.id), ["m1"])
        let files = try FileManager.default.contentsOfDirectory(atPath: dir.path)
        XCTAssertFalse(files.contains(where: NotesFile.isAudio), "text only")
        XCTAssertNotNil(PendingCall.makeID().range(of: "^[A-Za-z0-9_-]{1,40}$", options: .regularExpression))
    }

    func testDoneTalking() {
        for t in ["that's all", "That’s it.", "thanks, that is all", "okay thank you, that's all for now", "bye", "Goodbye!", "stop listening", "go to sleep", "I’m done", "thank you"] {
            XCTAssertTrue(Talk.ends(t), t)
        }
        for t in ["that's all the files, delete them", "thanks, now open Notes", "stop", "open notes", "done", "say goodbye to Sam", ""] {
            XCTAssertFalse(Talk.ends(t), t)
        }
        XCTAssertEqual(Talk.seconds(saved: nil, keepListening: true), 30, "30 seconds unless changed")
        XCTAssertEqual(Talk.seconds(saved: 120, keepListening: true), 120, "two minutes when chosen")
        XCTAssertEqual(Talk.seconds(saved: 10, keepListening: true), 10)
        XCTAssertEqual(Talk.seconds(saved: 30, keepListening: false), 0, "Keep Listening off stays off")
        XCTAssertEqual(Talk.seconds(saved: 0, keepListening: true), 0)
        XCTAssertEqual(Talk.seconds(saved: 999, keepListening: true), 30, "only the choices on the menu")
    }

    func testSayingItAndTheWire() {
        XCTAssertEqual(NotesCommand("take notes"), .start)
        XCTAssertEqual(NotesCommand("Start taking notes."), .start)
        XCTAssertEqual(NotesCommand("okay, stop taking notes"), .stop)
        XCTAssertEqual(NotesCommand("notes so far"), .soFar)
        XCTAssertNil(NotesCommand("take notes on the PR"))
        XCTAssertNil(NotesCommand("open Notes"))
        XCTAssertEqual(NotesCommand.lastClause(of: "Can you send it by Friday? Stop taking notes"), .stop)
        XCTAssertNil(NotesCommand.lastClause(of: "Stop taking notes on that later"))
        XCTAssertNil(NotesCommand.lastClause(of: "stop taking notes. And then the budget"))
        XCTAssertEqual(NotesClock.indicator(754), "Taking notes · 12:34")
        XCTAssertEqual(NotesClock.text(3725), "1:02:05")

        let line = VoiceWire.notes(id: "m1", partial: false, started: t0, ended: t0.addingTimeInterval(60), segments: [NotesSegment(who: .others, at: 4000, text: "send it\u{7} Friday")])
        XCTAssertTrue(line.hasSuffix("\n"))
        let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
        XCTAssertEqual(o?["type"] as? String, "notes")
        XCTAssertEqual(o?["started"] as? Int, 1_800_000_000_000)
        XCTAssertEqual(((o?["segments"] as? [[String: Any]])?.first?["text"]) as? String, "send it Friday")
        XCTAssertEqual(((o?["segments"] as? [[String: Any]])?.first?["who"]) as? String, "others")

        let long = "## Summary\r\n" + String(repeating: "x", count: 40000)
        let reply = String(decoding: try! JSONSerialization.data(withJSONObject: ["v": 1, "type": "notes", "id": "m1", "partial": false, "markdown": long]), as: UTF8.self)
        XCTAssertEqual(VoiceWire.reply(reply), .notes(id: "m1", partial: false, markdown: long.replacingOccurrences(of: "\r\n", with: "\n")))
        XCTAssertEqual(VoiceWire.reply(#"{"v":1,"type":"notes-working","id":"m1","agent":"Claude"}"#), .notesWorking(id: "m1", agent: "Claude"))
        XCTAssertEqual(VoiceWire.reply(#"{"v":1,"type":"notes-error","id":"m1","message":"no"}"#), .notesError(id: "m1", message: "no"))
        XCTAssertNil(VoiceWire.reply(#"{"v":1,"type":"notes","id":"../x","markdown":"m"}"#))
        let longError = String(decoding: try! JSONSerialization.data(withJSONObject: ["v": 1, "type": "error", "message": String(repeating: "x", count: 40000)]), as: UTF8.self)
        XCTAssertNil(VoiceWire.reply(longError), "only notes may be long")
        XCTAssertEqual(VoiceWire.say(.notes(id: "m1", partial: false, markdown: "")), "Notes ready")
    }
}

final class WakeTests: XCTestCase {
    func testTheNameIsAnyShortNameElseFriedLiver() {
        XCTAssertEqual(Wake.cleanName(nil), "FriedLiver")
        XCTAssertEqual(Wake.cleanName("  Thor "), "Thor")
        XCTAssertEqual(Wake.cleanName("Iron\u{7}Man!"), "Iron Man")
        XCTAssertEqual(Wake.cleanName("one two three four"), "FriedLiver")
        XCTAssertEqual(Wake.cleanName(String(repeating: "x", count: 31)), "FriedLiver")
        XCTAssertEqual(Wake.cleanName("42"), "FriedLiver")
        XCTAssertEqual(Wake.nameForms("FriedLiver"), ["FriedLiver", "Fried Liver"])
        XCTAssertEqual(Wake.nameForms("Iron Man"), ["Iron Man", "IronMan"])
        XCTAssertEqual(Wake.phrase("thor"), "Hey thor")
        XCTAssertEqual(Wake.listeningLine("Thor"), "Listening for “Hey Thor”")
    }

    func testNamedAgentsWakeItAndSayWhoTheRequestIsFor() {
        // The Companion's own name and the editor's named agents (docs/WORKFORCE.md), as companion-cross/src/wake.js.
        let names = ["Thor", "Pilot", "Scout"]
        XCTAssertEqual(Wake.matchAny("Hey Pilot, work on another React project", names: names)?.name, "Pilot")
        XCTAssertEqual(Wake.matchAny("Hey Pilot, work on another React project", names: names)?.rest, "work on another React project")
        XCTAssertEqual(Wake.matchAny("hey thor open notepad", names: ["Thor", "Pilot"])?.name, "Thor", "its own name still wakes it")
        XCTAssertEqual(Wake.matchAny("Hey Max Two, stop", names: ["Max", "Max Two"])?.name, "Max Two", "the longer of two names that start alike")
        XCTAssertEqual(Wake.matchAny("Hey Max, stop", names: ["Max", "Max Two"])?.name, "Max")
        XCTAssertNil(Wake.matchAny("they piloted it", names: ["Pilot"]), "a name inside a word does not wake it")
        XCTAssertEqual(Wake.matchAny("Hey Scout, wait. Hey Pilot, go on", names: names)?.name, "Pilot", "the last name said")
        XCTAssertEqual(Wake.matchAny("Hey Scout, wait. Hey Pilot, go on", names: names)?.rest, "go on")
        // The window's named agents come in its link file; anything that is not a short name is left out.
        let withAgents = "{\"version\":1,\"pid\":11,\"address\":\"/Users/me/.friedliver/companion/voice-1.sock\",\"token\":\"\(String(repeating: "ab", count: 24))\",\"focusedAt\":9,\"workspace\":\"shop\",\"agents\":[\"Pilot\",\"Night Owl\",\"x\",7,\"Scout\"]}"
        XCTAssertEqual(VoiceLinkInfo.pick(texts: [withAgents]) { _ in true }?.agents, ["Pilot", "Night Owl", "Scout"])
        let without = withAgents.replacingOccurrences(of: #","agents":["Pilot","Night Owl","x",7,"Scout"]"#, with: "")
        XCTAssertEqual(VoiceLinkInfo.pick(texts: [without]) { _ in true }?.agents, [])
        // The request carries the agent's name; the answer in words is shown as it is.
        let object = { (line: String) in (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any] ?? [:] }
        XCTAssertEqual(object(VoiceWire.ended(utterance: "u", seq: 0, text: "work on it", to: "Pilot"))["to"] as? String, "Pilot")
        XCTAssertNil(object(VoiceWire.partial(utterance: "u", seq: 0, text: "open notes"))["to"], "no name: no `to`")
        let said = VoiceWire.reply(#"{"v":1,"type":"said","agent":"Scout","text":"Scout is working on “PDF libraries”."}"#)
        XCTAssertEqual(said, .said(agent: "Scout", text: "Scout is working on “PDF libraries”."))
        XCTAssertEqual(said.map(VoiceWire.say), "Scout is working on “PDF libraries”.")
    }

    func testTheRequestAfterTheWakeWord() {
        XCTAssertEqual(Wake.match("Hey Thor, can you please open Antigravity and create a tic-tac-toe game.", name: "Thor"), "can you please open Antigravity and create a tic-tac-toe game.")
        XCTAssertEqual(Wake.match("hey fried liver open notes", name: "FriedLiver"), "open notes")
        XCTAssertEqual(Wake.match("OK IronMan. Split the window", name: "Iron Man"), "Split the window")
        XCTAssertEqual(Wake.match("Hey Thor", name: "Thor"), "")
        XCTAssertEqual(Wake.match("hey Thor stop hey thor open mail", name: "Thor"), "open mail")
        XCTAssertEqual(Wake.match("Hey Thór, open mail", name: "Thor"), "open mail")
        for miss in ["they thought about it", "Thor open mail", "hey there Thor", "hey thorough job", ""] {
            XCTAssertNil(Wake.match(miss, name: "Thor"), miss)
        }
    }

    func testTheNameAloneWakesItOnlyWhenTurnedOnAndOnlyFirst() {
        XCTAssertNil(Wake.match("Jarvis, open Notes", name: "Jarvis"), "off: the name alone does not wake it")
        XCTAssertEqual(Wake.match("Jarvis, open Notes", name: "Jarvis", bare: true), "open Notes")
        XCTAssertEqual(Wake.match("jarvis", name: "Jarvis", bare: true), "")
        XCTAssertEqual(Wake.match("Fried Liver open mail", name: "FriedLiver", bare: true), "open mail")
        XCTAssertEqual(Wake.match("Hey Jarvis, stop", name: "Jarvis", bare: true), "stop")
        for miss in ["I told Jarvis about it", "ok so Jarvis", "Jarvisson", "the Jarvis thing"] {
            XCTAssertNil(Wake.match(miss, name: "Jarvis", bare: true), miss)
        }
        XCTAssertNil(Wake.match("Max open mail", name: "Max", bare: true), "under 4 letters needs the greeting")
        XCTAssertEqual(Wake.matchAny("Pilot, work on the tests", names: ["Jarvis", "Pilot"], bare: true)?.name, "Pilot")
        XCTAssertNil(Wake.matchAny("Pilot, work on the tests", names: ["Jarvis", "Pilot"]))
        XCTAssertEqual(Wake.phrase("Jarvis", bare: true), "Jarvis")
        XCTAssertEqual(Wake.listeningLine("Jarvis", bare: true), "Listening for “Jarvis”")
    }

    /// The owner (2026-12-20): "Hey Maya", just "Maya", and "Maya, Maya" all wake her, as the first thing said; the
    /// helper's look is never a name. The app always passes bare: true for her (AppDelegate.wakeBareNow).
    func testHeyMayaJustMayaAndMayaMayaWakeHer() {
        let cases: [(String, String)] = [
            ("Hey Maya open Notes", "open Notes"), ("Maya open Notes", "open Notes"), ("Maya, Maya, open Notes", "open Notes"),
            ("maya maya", ""), ("Maya", ""), ("Hey Maya, hey Maya, open mail", "open mail"), ("Maya, hey Maya, open mail", "open mail"),
            ("hey maya maya maya open Notes", "open Notes"),
        ]
        for (said, rest) in cases {
            let m = Wake.matchAny(said, names: [FirstRun.maya, "Pilot"], bare: true)
            XCTAssertEqual(m?.name, "Maya", said)
            XCTAssertEqual(m?.rest, rest, said)
        }
        for miss in ["I told Maya about it", "ask Maya later", "Mayan ruins", "hey mayan", ""] {
            XCTAssertNil(Wake.matchAny(miss, names: [FirstRun.maya], bare: true), miss)
        }
        XCTAssertNil(Wake.match("Hey Thunder, open Notes", name: FirstRun.maya, bare: true), "a helper's look does not wake her")
        XCTAssertEqual(Wake.matchAny("Hey Pilot, Maya is here", names: [FirstRun.maya, "Pilot"], bare: true)?.rest, "Maya is here", "a named agent first: its request keeps her name")
        // Whisper's words after the wake: every repeat of her name at the start taken off, her name later on kept.
        XCTAssertEqual(WhisperModel.afterWake("Maya. Maya, open Notes.", names: ["Maya"]), "open Notes.")
        XCTAssertEqual(WhisperModel.afterWake("Maya, hey Maya, open Notes.", names: ["Maya"]), "open Notes.")
        XCTAssertEqual(WhisperModel.afterWake("Maya Maya", names: ["Maya"]), "")
        XCTAssertEqual(WhisperModel.afterWake("Maya, tell Maya hello.", names: ["Maya"]), "tell Maya hello.")
        XCTAssertEqual(WhisperModel.afterWake("I told Maya about it.", names: ["Maya"]), "I told Maya about it.")
    }
}

final class WakeControlsTests: XCTestCase {
    func testSensitivityThresholdsAndStoredValue() {
        XCTAssertEqual(WakeSensitivity(stored: nil), .normal)
        XCTAssertEqual(WakeSensitivity(stored: "loud"), .normal)
        XCTAssertEqual(WakeSensitivity(stored: "low"), .low)
        XCTAssertGreaterThan(WakeSensitivity.low.threshold, WakeSensitivity.normal.threshold)
        XCTAssertGreaterThan(WakeSensitivity.normal.threshold, WakeSensitivity.high.threshold)
    }

    func testHighWakesOnTheFirstPartialResult() {
        var gate = WakeGate(.high)
        XCTAssertTrue(gate.heard(matched: true, isFinal: false, confidences: [0, 0]))
    }

    func testNormalNeedsTwoPartialResultsInARow() {
        var gate = WakeGate(.normal)
        XCTAssertFalse(gate.heard(matched: true, isFinal: false, confidences: []))
        XCTAssertFalse(gate.heard(matched: false, isFinal: false, confidences: []))
        XCTAssertFalse(gate.heard(matched: true, isFinal: false, confidences: []))
        XCTAssertTrue(gate.heard(matched: true, isFinal: false, confidences: []))
    }

    func testLowWaitsForAConfidentFinalResult() {
        var gate = WakeGate(.low)
        XCTAssertFalse(gate.heard(matched: true, isFinal: false, confidences: []))
        XCTAssertFalse(gate.heard(matched: true, isFinal: false, confidences: []))
        XCTAssertFalse(gate.heard(matched: true, isFinal: true, confidences: [0.9, 0.5]))
        XCTAssertTrue(gate.heard(matched: true, isFinal: true, confidences: [0.9, 0.8]))
        XCTAssertFalse(gate.heard(matched: false, isFinal: true, confidences: [1]))
    }

    func testTheIndicatorAlwaysSaysWhetherItListens() {
        XCTAssertEqual(WakeIndicator.state(on: false, muted: true, listening: true), .off)
        XCTAssertEqual(WakeIndicator.state(on: true, muted: true, listening: true), .muted)
        XCTAssertEqual(WakeIndicator.state(on: true, muted: false, listening: true), .listening)
        XCTAssertEqual(WakeIndicator.state(on: true, muted: false, listening: false), .paused)
        XCTAssertEqual(WakeIndicator.muted.symbol(phrase: "Hey Thor").name, "mic.slash.circle.fill")
        XCTAssertTrue(WakeIndicator.listening.symbol(phrase: "Hey Thor").words.contains("Hey Thor"))
    }
}

final class FirstRunTests: XCTestCase {
    private func data(_ s: String) -> Data { Data(s.utf8) }

    func testTheSharedChoiceIsABuiltInCharacterAndTheWakeWordOnly() {
        XCTAssertEqual(FirstRun.parse(data(#"{"v":1,"character":"owl","wake":true,"at":1765800000000,"by":"editor"}"#)),
                       FirstRun.Shared(character: "owl", wake: true, at: 1765800000000, by: "editor"))
        XCTAssertNil(FirstRun.parse(data(#"{"v":1,"character":"../evil","wake":true,"at":1}"#)), "only a built-in character")
        XCTAssertNil(FirstRun.parse(data(#"{"v":1,"character":"owl","wake":1,"at":1}"#)), "a number is not a yes")
        XCTAssertNil(FirstRun.parse(data(#"{"v":2,"character":"owl","wake":true,"at":1}"#)))
        XCTAssertNil(FirstRun.parse(data(#"{"v":1,"character":"owl","wake":true}"#)))
        XCTAssertNil(FirstRun.parse(data("not json")))
        XCTAssertNil(FirstRun.parse(Data(repeating: 32, count: 5000)), "not a big file")
    }

    func testWhatTheCompanionWritesReadsBackAsItsOwn() {
        let s = FirstRun.Shared(character: "thunder", wake: false, at: 42, by: "companion")
        XCTAssertEqual(FirstRun.parse(FirstRun.encode(s)), s)
    }

    func testMayasNameComesWithTheSetupAndNoOtherName() {
        let maya = FirstRun.parse(data(#"{"v":1,"character":"jas","wake":true,"at":5,"by":"editor","name":"Maya"}"#))
        XCTAssertEqual(maya?.name, "Maya")
        XCTAssertNil(FirstRun.parse(data(#"{"v":1,"character":"jas","wake":true,"at":5,"name":"Thor"}"#))?.name, "only Maya")
        XCTAssertNil(FirstRun.parse(data(#"{"v":1,"character":"jas","wake":true,"at":5}"#))?.name)
        let s = FirstRun.Shared(character: "jas", wake: true, at: 6, by: "companion", name: "Maya")
        XCTAssertEqual(FirstRun.parse(FirstRun.encode(s)), s, "the Companion keeps her name when it writes the choice back")
    }

    func testOnlyANewerChoiceIsTaken() {
        let s = FirstRun.Shared(character: "fox", wake: true, at: 10, by: "editor")
        XCTAssertEqual(FirstRun.newer(s, than: 9), s)
        XCTAssertNil(FirstRun.newer(s, than: 10))
        XCTAssertNil(FirstRun.newer(nil, than: 0))
    }

    func testShownUntilDoneAndNeverInTheCommandLineChecks() {
        XCTAssertTrue(FirstRun.shouldShow(done: false, arguments: ["Companion"]))
        XCTAssertFalse(FirstRun.shouldShow(done: true, arguments: ["Companion"]))
        XCTAssertFalse(FirstRun.shouldShow(done: false, arguments: ["Companion", "--wake-check", "a.aiff"]))
    }

    func testEachPermissionOffersWhatOnlyThePersonCanDo() {
        XCTAssertEqual(FirstRun.offer(.notAsked), .ask)
        XCTAssertEqual(FirstRun.offer(.denied), .openSettings)
        XCTAssertEqual(FirstRun.offer(.granted), .none)
        XCTAssertEqual(FirstRun.offer(.restricted), .none)
        XCTAssertTrue(FirstRun.words(.granted).contains("Allowed"))
        XCTAssertTrue(FirstRun.voiceReady(microphone: .granted, speech: .granted))
        XCTAssertFalse(FirstRun.voiceReady(microphone: .granted, speech: .notAsked))
        XCTAssertTrue(FirstRun.microphonePane.hasSuffix("Privacy_Microphone"))
        XCTAssertTrue(FirstRun.speechPane.hasSuffix("Privacy_SpeechRecognition"))
    }

    func testTheCharactersAreTheEditorsList() throws {
        // The editor's setup lists the same eight (extensions/friedliver-agents/src/shared/firstRun.ts).
        let here = URL(fileURLWithPath: #filePath)
        let ts = here.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("extensions/friedliver-agents/src/shared/firstRun.ts")
        let text = try String(contentsOf: ts, encoding: .utf8)
        for name in Cast.names { XCTAssertTrue(text.contains("{ id: '\(name)',"), name) }
    }
}

final class WhisperModelTests: XCTestCase {
    func testThePinnedModelIsTheWindowsOne() {
        XCTAssertEqual(WhisperModel.sha256.count, 64)
        XCTAssertEqual(WhisperModel.url.absoluteString, "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base.en-q8_0.bin")
    }

    func testAudioGoesInOnStdinAndWordsComeOutOnStdout() {
        let a = WhisperModel.arguments(model: "/m.bin", samples: 16_000 * 3, threads: 4, prompt: "Hey Fox.")
        XCTAssertEqual(Array(a.prefix(7)), ["-m", "/m.bin", "-f", "-", "-otxt", "-of", "-"])
        XCTAssertEqual(a.last, "Hey Fox.")
        XCTAssertEqual(WhisperModel.audioContext(samples: 16_000 * 3), 512)
        XCTAssertEqual(WhisperModel.audioContext(samples: 16_000 * 10), 768)
        XCTAssertEqual(WhisperModel.audioContext(samples: 16_000 * 30), 1500)
    }

    func testWavAndCleaning() {
        let w = WhisperModel.wav(Data(count: 320))
        XCTAssertEqual(w.count, 364)
        XCTAssertEqual(String(decoding: w.prefix(4), as: UTF8.self), "RIFF")
        XCTAssertEqual(WhisperModel.clean(" [BLANK_AUDIO]\n Make the button blue. (music)\n"), "Make the button blue.")
        XCTAssertEqual(WhisperModel.clean("Make me a react counter app. Make me a react counter app."), "Make me a react counter app.")
        XCTAssertEqual(WhisperModel.afterWake("A Fox. Make me a React counter app.", names: ["Fox"]), "Make me a React counter app.")
        XCTAssertEqual(WhisperModel.afterWake("Hey Fox, now test it in Chrome.", names: ["Fox"]), "now test it in Chrome.")
        XCTAssertEqual(WhisperModel.afterWake("Open Firefox.", names: ["Fox"]), "Open Firefox.")
        XCTAssertEqual(WhisperModel.afterWake("Pay Fox. Make the button blue.", names: ["Fox"]), "Make the button blue.")
        XCTAssertEqual(WhisperModel.afterWake("A-Fox. Next tab.", names: ["Fox"]), "Next tab.")
        XCTAssertEqual(WhisperModel.afterWake("Fox. Next tab.", names: ["Fox"]), "Next tab.")
    }
}

final class SessionTests: XCTestCase {
    func testTheSessionShortcutStartsSendsAndStopsARunningRequest() {
        XCTAssertEqual(VoiceSession.action(listening: false, running: false), .start)
        XCTAssertEqual(VoiceSession.action(listening: true, running: true), .finish, "while it listens: that's all, send it")
        XCTAssertEqual(VoiceSession.action(listening: false, running: true), .stop, "pressed again during a run: stop it")
        var running = false
        let steps: [(VoiceReply, Bool)] = [(.ready(workspace: ""), false), (.started(agent: "Claude", text: "x"), true), (.sent(text: "y", into: "turn"), true),
                                           (.ready(workspace: "shop"), true), (.done, false), (.sent(text: "z", into: "next"), true), (.stopped, false),
                                           (.started(agent: "", text: "a"), true), (.error("no"), false)]
        for (reply, want) in steps {
            running = VoiceSession.running(running, after: reply)
            XCTAssertEqual(running, want, "\(reply)")
        }
    }

    func testSwitchingToTypingKeepsWhatWasNotSentAndNeverTheSameWordsTwice() {
        XCTAssertEqual(VoiceSession.draft(heard: "open TextEdit and type hello, and then save it", sent: ["open TextEdit and type hello"]), "and then save it")
        XCTAssertEqual(VoiceSession.draft(heard: "Open text edit and type hello and save", sent: ["open TextEdit", "and type hello"]), "and save", "respelt words line up by their letters")
        XCTAssertEqual(VoiceSession.draft(heard: "open notes", sent: []), "open notes")
        XCTAssertEqual(VoiceSession.draft(heard: "open notes", sent: ["close the window"]), "", "not lined up: nothing")
        XCTAssertEqual(VoiceSession.draft(heard: "open notes", sent: ["open notes"]), "")
        XCTAssertEqual(VoiceSession.withDraft("write to Sam", "and say thanks"), "write to Sam and say thanks")
        XCTAssertEqual(VoiceSession.withDraft("", "say thanks"), "say thanks")
    }

    /// What is said or typed while FriedLiver starts (VoiceLinkClient): held in order and sent once it listens; a stop
    /// takes all of it to drop, so nothing held before the stop reaches the editor after it.
    func testWhatIsHeldWhileFriedLiverStartsGoesInOrderAndAStopDropsIt() {
        var held = HeldLines<String>(limit: 3)
        XCTAssertTrue(held.hold("partial"))
        XCTAssertTrue(held.hold("ended"))
        XCTAssertTrue(held.hold("typed"))
        XCTAssertFalse(held.hold("one too many"), "full: that one is not sent, and its sender is told")
        XCTAssertEqual(held.items, ["partial", "ended", "typed"])
        // The orb's stop: all of it is taken, to drop (each typed line told it was not sent).
        XCTAssertEqual(held.take(), ["partial", "ended", "typed"])
        XCTAssertEqual(held.items, [], "nothing held is left to send once FriedLiver listens")
        XCTAssertEqual(held.take(), [], "FriedLiver then listens: nothing from before the stop goes")
        XCTAssertTrue(held.hold("said after the stop"), "what comes after the stop is held again, as usual")
        XCTAssertEqual(held.take(), ["said after the stop"])
        XCTAssertEqual(HeldLines<String>().limit, 1000)
    }

    /// A typed line counts as sent only on FriedLiver's `got` with its id (VoiceLinkClient.sendConfirmed); an older
    /// FriedLiver, whose `ready` has no `acks`, settles what waits as written, as before.
    func testATypedLineWaitsForFriedLiversGot() {
        var acks = AckWaits<String>()
        XCTAssertNil(acks.supported, "nothing known before ready")
        XCTAssertTrue(acks.wait("t1", "first"))
        XCTAssertTrue(acks.wait("t2", "second"))
        XCTAssertEqual(acks.ready(acks: true), [], "this editor answers got: nothing settles yet")
        XCTAssertNil(acks.settle("not-this-one"), "another line's got settles nothing")
        XCTAssertEqual(acks.settle("t1"), "first")
        XCTAssertNil(acks.settle("t1"), "settled once")
        XCTAssertEqual(acks.takeAll(), ["second"], "the link closed: what still waits is told")
        XCTAssertEqual(acks.count, 0)

        var older = AckWaits<String>()
        XCTAssertTrue(older.wait("t3", "held"))
        XCTAssertEqual(older.ready(acks: false), ["held"], "an older editor never answers: settled as written")
        XCTAssertFalse(older.wait("t4", "x"), "and later lines need no wait")
        older.reset()
        XCTAssertTrue(older.wait("t5", "new link"), "a new link: unknown again")

        let id = VoiceWire.newId()
        XCTAssertNotNil(id.range(of: "^[A-Za-z0-9_-]{1,40}$", options: .regularExpression), "an id the editor takes")
        XCTAssertNotEqual(id, VoiceWire.newId())
        let typed = try? JSONSerialization.jsonObject(with: Data(VoiceWire.typed("and make it bold", id: id).utf8)) as? [String: Any]
        XCTAssertEqual(typed?["id"] as? String, id)
        let plain = try? JSONSerialization.jsonObject(with: Data(VoiceWire.typed("x").utf8)) as? [String: Any]
        XCTAssertNil(plain?["id"], "no id unless given")
        XCTAssertEqual(VoiceWire.got(#"{"v":1,"type":"got","id":"t1"}"#), "t1")
        XCTAssertNil(VoiceWire.got(#"{"v":1,"type":"got","id":"bad id!"}"#))
        XCTAssertNil(VoiceWire.got(#"{"v":1,"type":"ready","workspace":"w"}"#))
        XCTAssertEqual(VoiceWire.readyAcks(#"{"v":1,"type":"ready","workspace":"w","acks":true}"#), true)
        XCTAssertEqual(VoiceWire.readyAcks(#"{"v":1,"type":"ready","workspace":"w"}"#), false, "an older FriedLiver")
        XCTAssertNil(VoiceWire.readyAcks(#"{"v":1,"type":"done"}"#))
        XCTAssertNil(VoiceWire.reply(#"{"v":1,"type":"got","id":"t1"}"#), "got is never a reply to show")
        XCTAssertTrue(VoiceSession.notConfirmed.hasPrefix("Not confirmed"))
        XCTAssertTrue(Feedback.isName("voice: not confirmed"), "its fixed name for Send Feedback")
    }

    func testANotSentLineSaysSo() {
        XCTAssertTrue(VoiceSession.notSent.hasPrefix("Not sent"))
        XCTAssertTrue(Feedback.isName("voice: not sent"), "its fixed name for Send Feedback")
    }

    func testTheWireHasStopAndDone() {
        let stop = (try? JSONSerialization.jsonObject(with: Data(VoiceWire.stop().utf8))) as? [String: Any] ?? [:]
        XCTAssertEqual(stop["type"] as? String, "stop")
        XCTAssertEqual(stop["v"] as? Int, 1)
        XCTAssertEqual(stop.count, 2, "nothing else rides on it")
        XCTAssertEqual(VoiceWire.reply("{\"v\":1,\"type\":\"done\"}"), .done)
        XCTAssertEqual(VoiceWire.say(.done), "Done")
    }
}

final class FeedbackTests: XCTestCase {
    func testOnlyFixedNamesAreKeptNeverWhatWasSaid() {
        var recent = Feedback.Recent()
        recent.add("voice: listening")
        recent.add("voice: open my bank and type hunter2")
        recent.add("notes: started", ok: false)
        XCTAssertEqual(recent.items.map(\.name), ["voice: listening", "notes: started"])
        for _ in 0..<40 { recent.add("voice: typed") }
        XCTAssertEqual(recent.items.count, Feedback.keep)
    }

    func testTheIssueHasTheVersionTheSystemAndTheLastActionsNewestFirst() {
        let t0 = Date(timeIntervalSince1970: 1_797_411_600) // 2026-12-16 09:00:00 UTC
        let actions = [Feedback.Action(at: t0, name: "voice: listening", ok: true), Feedback.Action(at: t0.addingTimeInterval(60), name: "notes: started", ok: false),
                       Feedback.Action(at: t0, name: "voice: say my password is hunter2 ok", ok: true)]
        let report = Feedback.report(product: "FriedLiver Companion", version: "0.3.0", os: "macOS Version 26.1", arch: "arm64", actions: actions)
        XCTAssertEqual(report.title, "Feedback: FriedLiver Companion 0.3.0")
        XCTAssertTrue(report.body.contains("- FriedLiver Companion: 0.3.0"))
        XCTAssertTrue(report.body.contains("- System: macOS Version 26.1 (arm64)"))
        let later = report.body.range(of: "09:01:00 notes: started (failed)")
        let earlier = report.body.range(of: "09:00:00 voice: listening")
        XCTAssertNotNil(later)
        XCTAssertNotNil(earlier)
        XCTAssertTrue(later!.lowerBound < earlier!.lowerBound, "newest first")
        XCTAssertFalse(report.body.contains("hunter2"))
        let issue = Feedback.issueURL(product: "FriedLiver Companion", version: "0.3.0", os: "macOS", arch: "arm64", actions: actions)
        let parts = URLComponents(url: issue.url, resolvingAgainstBaseURL: false)!
        XCTAssertEqual(parts.host, "github.com")
        XCTAssertEqual(parts.path, "/MrArun005/FriedLiver-Code/issues/new")
        XCTAssertEqual(parts.queryItems?.first(where: { $0.name == "body" })?.value, issue.body, "the text arrives as it was shown")
        XCTAssertLessThanOrEqual(issue.url.absoluteString.count, Feedback.urlMax)
    }
}
