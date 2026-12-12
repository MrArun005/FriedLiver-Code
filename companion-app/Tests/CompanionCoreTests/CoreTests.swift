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
