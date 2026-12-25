import XCTest
@testable import CompanionCore

/// The parts of running Maya's model on the Mac that need no Mac: the pinned ONNX Runtime, the download's progress, the
/// archive's extraction rules, the C API's places, the model's input shapes, letting the model go when idle, when a
/// reply is over, and which voice speaks.
final class MayaRuntimeTests: XCTestCase {
    private func isSHA256(_ s: String) -> Bool { s.count == 64 && s.allSatisfy { "0123456789abcdef".contains($0) } }

    func testTheRuntimeIsPinnedToMicrosoftsRelease() {
        let a = MayaRuntime.archive
        XCTAssertEqual(a.url.absoluteString, "https://github.com/microsoft/onnxruntime/releases/download/v1.32.0/onnxruntime-osx-arm64-1.32.0.tgz")
        XCTAssertEqual(a.bytes, 38_721_388)
        XCTAssertEqual(a.sha256, "8ddca23f532b9d4fbb279ba9b08dab6c0ac94fdc9aec2eb44a1db7049216c043")
        XCTAssertTrue(a.url.absoluteString.hasSuffix(a.name))
        XCTAssertTrue(a.name.contains(MayaRuntime.version))
        XCTAssertTrue(isSHA256(a.sha256) && isSHA256(MayaRuntime.librarySHA256) && isSHA256(MayaRuntime.licenseSHA256))
        XCTAssertEqual(MayaRuntime.commit.count, 40)
        XCTAssertTrue(MayaRuntime.libraryMember.hasPrefix(MayaRuntime.top + "/") && MayaRuntime.libraryMember.hasSuffix(MayaRuntime.libraryName))
        XCTAssertTrue(MayaRuntime.licenseMember.hasPrefix(MayaRuntime.top + "/"))
        XCTAssertGreaterThan(MayaRuntime.libraryBytes, a.bytes) // the library unpacks larger than the gzipped archive
    }

    func testEveryDownloadIsHTTPSPinnedAndNamedOnce() {
        let files = MayaDownload.files
        XCTAssertEqual(files.first, MayaRuntime.archive)
        XCTAssertEqual(Set(files.map(\.name)).count, files.count)
        XCTAssertTrue(files.allSatisfy { $0.url.scheme == "https" && $0.bytes > 0 && isSHA256($0.sha256) })
        XCTAssertEqual(MayaDownload.totalBytes, 208_578_354)
        XCTAssertEqual(MayaDownload.sizeLabel, "209 MB")
    }

    func testProgressIsOfTheWholeDownload() {
        XCTAssertEqual(MayaDownload.percent(done: [], current: 0), 0)
        XCTAssertEqual(MayaDownload.percent(done: [MayaRuntime.archive.name], current: 0), 18)
        XCTAssertEqual(MayaDownload.percent(done: [MayaRuntime.archive.name], current: MayaFiles.model.bytes), 96)
        XCTAssertEqual(MayaDownload.percent(done: MayaDownload.files.map(\.name), current: 0), 100)
        XCTAssertEqual(MayaDownload.percent(done: MayaDownload.files.map(\.name), current: 1_000_000_000), 100)
        XCTAssertEqual(MayaDownload.percent(done: ["something else"], current: -5), 0)
    }

    func testOnlyTheTwoNamedEntriesAreUnpackedIntoTheGivenFolder() {
        let args = MayaRuntime.tarArguments(archive: "/s/a.tgz", into: "/s/maya/.unpack-1")
        XCTAssertEqual(args, ["-x", "-z", "-f", "/s/a.tgz", "-C", "/s/maya/.unpack-1",
                              "onnxruntime-osx-arm64-1.32.0/lib/libonnxruntime.1.32.0.dylib", "onnxruntime-osx-arm64-1.32.0/LICENSE"])
        XCTAssertFalse(args.contains("-P"))
        XCTAssertFalse(args.contains { $0.contains("..") })
    }

    func testInsideMeansUnderTheFolderAfterDotDotIsWorkedOut() {
        XCTAssertTrue(MayaRuntime.isInside("/a/b/c/d", root: "/a/b"))
        XCTAssertTrue(MayaRuntime.isInside("/a/b", root: "/a/b"))
        XCTAssertTrue(MayaRuntime.isInside("/a/b/c", root: "/a/b/"))
        XCTAssertFalse(MayaRuntime.isInside("/a/bc", root: "/a/b"))
        XCTAssertFalse(MayaRuntime.isInside("/a/b/../c", root: "/a/b"))
        XCTAssertFalse(MayaRuntime.isInside("/etc/passwd", root: "/a/b"))
    }

    func testTheCAPIPlacesAreDistinctAndInsideTheTable() {
        XCTAssertEqual(OrtTable.apiVersion, 32)
        XCTAssertEqual(Set(OrtTable.all).count, OrtTable.all.count)
        XCTAssertTrue(OrtTable.all.allSatisfy { $0 >= 0 && $0 < OrtTable.count })
        // The first entries of OrtApi have been the same since version 1: CreateStatus, GetErrorCode, GetErrorMessage,
        // CreateEnv; Run is 9 and CreateSessionOptions 10.
        XCTAssertEqual([OrtTable.getErrorMessage, OrtTable.createEnv, OrtTable.run, OrtTable.createSessionOptions], [2, 3, 9, 10])
        XCTAssertEqual([OrtTable.float32, OrtTable.int64], [1, 7])
    }

    func testTheInputsAreShapedForTheTokens() {
        let ids: [Int64] = [0, 50, 83, 54, 0]
        let s = MayaFeeds.shapes(ids: ids)
        XCTAssertEqual(s.ids, [1, 5])
        XCTAssertEqual(s.style, [1, 256])
        XCTAssertEqual(s.speed, [1])
        XCTAssertEqual(MayaFeeds.inputNames, ["input_ids", "style", "speed"])
        XCTAssertEqual(MayaFeeds.outputName, "waveform")
        XCTAssertEqual(MayaFeeds.threads(cores: 14), 6)
        XCTAssertEqual(MayaFeeds.threads(cores: 4), 2, "half: threads that wait for one another all wait for the busiest core")
        XCTAssertEqual(MayaFeeds.threads(cores: 0), 1)
    }

    func testTheModelIsLetGoAfterFiveIdleMinutes() {
        let t0 = Date(timeIntervalSince1970: 1_000_000)
        var idle = MayaIdle()
        XCTAssertEqual(MayaIdle.seconds, 300)
        XCTAssertFalse(idle.due(t0), "never used: nothing to let go")
        idle.begin(t0)
        XCTAssertFalse(idle.due(t0.addingTimeInterval(1000)), "not while a piece is being made")
        idle.end(t0.addingTimeInterval(2))
        XCTAssertFalse(idle.due(t0.addingTimeInterval(2 + 299)))
        XCTAssertTrue(idle.due(t0.addingTimeInterval(2 + 300)))
        idle.begin(t0.addingTimeInterval(200)); idle.end(t0.addingTimeInterval(201))
        XCTAssertFalse(idle.due(t0.addingTimeInterval(302)), "a later use starts the 5 minutes again")
        idle.unloaded()
        XCTAssertFalse(idle.due(t0.addingTimeInterval(10_000)))
    }

    func testAReplyIsOverOnceEverythingIsMadeAndPlayed() {
        var p = MayaPlayback()
        p.scheduled(); p.scheduled()
        XCTAssertFalse(p.played(), "a piece is still to come")
        XCTAssertFalse(p.finishedMaking(), "one is still playing")
        XCTAssertTrue(p.played())
        XCTAssertFalse(p.played(), "only once")
    }

    func testAReplyWhoseLastPieceFailedIsStillOver() {
        var p = MayaPlayback()
        p.scheduled()
        XCTAssertFalse(p.played()) // the first piece played while the last was being made, and the last failed
        XCTAssertTrue(p.finishedMaking())
        var none = MayaPlayback()
        XCTAssertTrue(none.finishedMaking(), "nothing could be made")
    }

    func testMayaIsTheVoiceOnceLoadedUnlessAnotherWasPicked() {
        XCTAssertEqual(VoiceDefault.choice(stored: nil, mayaReady: false), "jarvis")
        XCTAssertEqual(VoiceDefault.choice(stored: nil, mayaReady: true), "maya")
        XCTAssertEqual(VoiceDefault.choice(stored: "system", mayaReady: true), "system")
        XCTAssertEqual(VoiceDefault.choice(stored: "jarvis", mayaReady: true), "jarvis")
        XCTAssertEqual(VoiceDefault.choice(stored: "maya", mayaReady: false), "maya")
        XCTAssertEqual(VoiceDefault.choice(stored: "unknown", mayaReady: true), "maya")
    }
}
