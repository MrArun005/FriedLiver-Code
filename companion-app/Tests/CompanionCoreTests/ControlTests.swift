import Foundation
import XCTest
@testable import CompanionCore

/// "Stop", "wait" and "go on" without her name: the same lists as companion-cross/test/ears.js.
final class ControlWordsTests: XCTestCase {
    private func all(_ list: [String], _ want: ControlWords.Means?, only: Bool = false) {
        for t in list { XCTAssertEqual(ControlWords.means(t, only: only), want, t) }
    }

    func testStops() {
        all(["Stop.", "stop", "STOP!", "Okay, stop.", "No, no, stop!", "Maya, stop.", "My a stop.", "And stop.", "Hey Maya, cancel that.", "Cancel.", "Cancel that, please.", "Stop, stop, stop.", "Never mind.", "Wait, cancel.", "wait cancel",
             "Stop. Open Notes instead.", "Stop talking.", "Be quiet.", "Stop the server.", "Stop the payment.", "Stop sending.", "Stop right there.", "Stop, don't send it.", "Stop don't send it", "Cancel the order.", "stop and then open notes", "Stop. Go on.", "Yes, stop."], .stop)
        all(["No, stop.", "Stop! Stop it!"], .stop, only: true)
        all(["Stop. Open Notes instead.", "stop and then open notes"], nil, only: true)
    }

    func testWaits() {
        all(["Wait.", "Hold on.", "Hang on!", "Maya, wait.", "Okay, hold on.", "Wait a second.", "Wait. Wait.", "Wait, don't send it.", "Wait, not that one.", "Hold on a second.", "Just a second.", "Hold it.", "Pause it.", "Don't send it!",
             "No, don't!", "Don’t do that.", "No, no, no!", "Not yet.", "Wait for the bus.", "Wait. Open Notes.", "Go on, wait."], .wait)
    }

    func testAskedForInMoreWords() {
        for only in [false, true] {
            all(["I said stop.", "Can you stop?", "Can you stop that please?", "Will you stop?", "You can stop now.", "You should stop.", "Maya, can you stop?", "Maya, I want you to stop.", "Let's stop here.", "That's enough.", "Enough.", "Quit.", "Quit it."], .stop, only: only)
            all(["Could you wait?", "Please can you wait a second?", "I said wait.", "Freeze."], .wait, only: only)
        }
        all(["Can you stop the payment to Dana?"], .stop)
        all(["You can go on now.", "Can you continue?", "Can you stop the music?", "You can cancel any time."], nil)
        all(["Can you cancel my subscription on the site?", "Could you wait for the download and open it?"], nil, only: true)
        for (want, list) in [(ControlWords.Spotted.word(.stop), ["Top.", "I think you should top.", "Can you stop?"]), (.word(.wait), ["Weight.", "Can you please weight?"]),
                             (.ask, ["He told me to stop.", "Make that stop.", "You can cancel any time.", "Somebody wait."]),
                             (.nothing, ["Don't stop.", "Do not stop.", "A bus stop.", "There is a bus stop.", "The stop button is red.", "The weight is wrong.", "I can't wait.", "They put me on hold.", "Open Notes.", "Stop the music.", "Maya, stop the timer.", "Stop listening.", ""])] {
            for t in list { XCTAssertEqual(ControlWords.spotted(t), want, t) }
        }
    }

    func testGoesAndNone() {
        all(["Go on.", "Okay, go on.", "Continue.", "Carry on."], .go)
        all(["Don't stop.", "Don’t stop.", "There is a bus stop.", "He told me to stop.", "Nonstop.", "I can't wait.", "The weight is wrong.", "", "um", "Okay.", "Maya.", "Go on. Delete it.", "Go on then.", "No.", "Don't worry about it.",
             "Stop the music.", "Pause the music.", "Stop the timer.", "Stop taking notes.", "Stop listening.",
             // Words that allow something are none of these.
             "Yes.", "Go ahead.", "Allow it.", "Do it.", "Send it.", "Open Notes."], nil)
        XCTAssertTrue(ControlWords.named("Maya, go on."))
        XCTAssertFalse(ControlWords.named("Go on."))
    }
}

/// The lines of it on the voice link (extensions/friedliver-agents/src/shared/voice.ts).
final class ControlWireTests: XCTestCase {
    func testHoldAndGo() {
        XCTAssertEqual(VoiceWire.hold(), "{\"type\":\"hold\",\"v\":1}\n")
        XCTAssertEqual(VoiceWire.go(), "{\"type\":\"go\",\"v\":1}\n")
        XCTAssertEqual(VoiceWire.reply("{\"v\":1,\"type\":\"held\",\"on\":true,\"running\":true}"), .held(on: true, running: true))
        XCTAssertEqual(VoiceWire.reply("{\"v\":1,\"type\":\"held\",\"on\":false,\"over\":true}"), .held(on: false, over: true))
        XCTAssertNil(VoiceWire.spoken(.held(on: false, over: true)))
        XCTAssertEqual(VoiceWire.spoken(.held(on: true)), "Waiting.")
        XCTAssertEqual(VoiceWire.hold(quiet: true), "{\"quiet\":true,\"type\":\"hold\",\"v\":1}\n")
        XCTAssertEqual(VoiceWire.go(quiet: true), "{\"quiet\":true,\"type\":\"go\",\"v\":1}\n")
        XCTAssertTrue(VoiceWire.extra("{\"v\":1,\"type\":\"held\",\"on\":true,\"quiet\":true}").quiet)
        let ready = VoiceWire.extra("{\"v\":1,\"type\":\"ready\",\"holds\":true,\"held\":true,\"working\":true}")
        XCTAssertTrue(ready.holds && ready.held && ready.working && !ready.telling)
        XCTAssertEqual(Orb.view(Orb.Input(held: true)).mode, .paused)
    }
}

/// FriedLiver behind her, ended without having been closed (the same cases as companion-cross/test/behind.js).
final class BehindTests: XCTestCase {
    func testStartedAgainAndSaid() {
        var b = Behind()
        let at = Date()
        b.heard(.started(agent: "Claude", text: "Email the report to Dana"), working: false)
        b.heard(.sent(text: "and copy Lee", into: "turn"), working: false)
        XCTAssertNil(b.ended(.runs, now: at))
        let first = b.ended(.crashed, now: at)
        XCTAssertEqual(first?.restart, true)
        XCTAssertEqual(Behind.line(restarted: true, was: first?.was ?? ""), "FriedLiver stopped unexpectedly. It runs again. You had asked: “Email the report to Dana” and 1 more. I don’t know how much of it was done, and I did not start it again.")
        b.heard(.started(agent: "Claude", text: "x"), working: false)
        b.heard(.done, working: false)
        XCTAssertEqual(b.ended(.crashed, now: at)?.was, "")
        XCTAssertNil(b.ended(.closed, now: at))
        XCTAssertEqual(b.ended(.crashed, now: at)?.restart, true)
        XCTAssertEqual(b.ended(.crashed, now: at)?.restart, false) // not for ever
        XCTAssertEqual(b.ended(.crashed, now: at + 601)?.restart, true)
        XCTAssertEqual(Behind.how(alive: false, file: true), .crashed)
        let app = FileManager.default.temporaryDirectory.appendingPathComponent("behind-\(UUID().uuidString).app")
        let ext = app.appendingPathComponent("Contents/Resources/app/extensions/friedliver-agents")
        XCTAssertFalse(Behind.can(app))
        try? FileManager.default.createDirectory(at: ext, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: ext.appendingPathComponent("package.json").path, contents: Data("{\"version\":\"0.1.1\"}".utf8))
        XCTAssertFalse(Behind.can(app))
        FileManager.default.createFile(atPath: ext.appendingPathComponent("package.json").path, contents: Data("{\"behindMaya\":true}".utf8))
        XCTAssertTrue(Behind.can(app))
        try? FileManager.default.removeItem(at: app)
        XCTAssertEqual(Behind.how(alive: false, file: false), .closed)
        XCTAssertEqual(Behind.how(alive: true, file: true), .runs)
    }
}

/// What the app hands over when the Mac's own voice speaks (VoiceSpeaker): words, no sound, rate 0. It ended the app at her
/// first answer on every Mac without her own voice (CI's Mac, run 51747467799).
final class SystemVoiceTests: XCTestCase {
    func testWordsWithNoSound() {
        var her = HerVoice()
        her.next(now: 1000)
        her.said("Say stop to end it.", samples: [], rate: 0, now: 1000)
        XCTAssertTrue(her.talking(now: 1500))
        XCTAssertFalse(her.known(now: 1500))
        XCTAssertTrue(her.spoke(.stop, samples: [Float](repeating: 0.1, count: 8000), from: 1100, to: 1600, phraseAt: nil))
    }
}

/// The person's "wait" and a noise's hold, in every order (the same cases as companion-cross/test/ears.js).
final class HeldWorkTests: XCTestCase {
    func testAWaitIsThePersons() {
        var w = HeldWork()
        XCTAssertTrue(w.probe())
        XCTAssertEqual(w.answered(on: true, nothing: false, quiet: true), .nothing)
        XCTAssertTrue(w.probed())
        XCTAssertFalse(w.held)
        XCTAssertEqual(w.answered(on: false, nothing: false, quiet: true), .nothing)
        // A noise before the editor answered the "wait", and after.
        w.wait()
        for _ in 0..<2 {
            XCTAssertTrue(w.held)
            XCTAssertFalse(w.probe())
            XCTAssertFalse(w.probed())
            XCTAssertEqual(w.answered(on: true, nothing: false, quiet: false), .asItIs)
        }
        XCTAssertNil(w.silence())
        w.go()
        XCTAssertEqual(w.answered(on: false, nothing: false, quiet: false), .asItIs)
        // A noise, let go, and "wait" before the editor answered either.
        XCTAssertTrue(w.probe())
        XCTAssertTrue(w.probed())
        w.wait()
        XCTAssertEqual(w.answered(on: true, nothing: false, quiet: true), .nothing)
        XCTAssertEqual(w.answered(on: false, nothing: false, quiet: true), .nothing)
        XCTAssertTrue(w.held)
        XCTAssertEqual(w.answered(on: true, nothing: false, quiet: false), .asItIs)
        // An editor that knows no quiet hold.
        w.end()
        XCTAssertTrue(w.probe())
        XCTAssertEqual(w.answered(on: true, nothing: false, quiet: false), .nothing)
        XCTAssertTrue(w.probed())
        XCTAssertEqual(w.answered(on: false, nothing: false, quiet: false), .nothing)
    }

    func testNothingIsClaimedThatIsNotKnown() {
        var w = HeldWork()
        w.wait()
        XCTAssertEqual(w.silence(), HeldWork.unsureOn)
        XCTAssertTrue(w.held) // "go on" and "stop" still count
        w.go()
        XCTAssertEqual(w.silence(), HeldWork.unsureOff)
        XCTAssertNil(w.silence())
        XCTAssertNil(w.broke())
        XCTAssertTrue(w.probe())
        w.wait(says: "I heard you.")
        XCTAssertEqual(w.answered(on: true, nothing: false, quiet: false), .says("I heard you."))
        XCTAssertEqual(w.broke(), HeldWork.lost)
        XCTAssertFalse(w.held)
        w.connected(held: true)
        XCTAssertTrue(w.held)
    }
}

/// The ears themselves, with made-up sound and a stand-in for the recognizers.
final class ControlEarsTests: XCTestCase {
    private final class Spot: PhraseSpotter {
        var says: [SpottedPhrase] = []
        private var fed = 0, said = false
        func open() { fed = 0; said = false }
        func push(_ samples: [Float]) -> [SpottedPhrase] {
            fed += samples.count / 16
            // Heard once it has all of the phrase and a little more, as the real one.
            guard !said, let w = says.first, fed >= w.lastMs + 400 else { return [] }
            said = true
            return says
        }
        func close() {}
        func hear(_ samples: [Float]) -> [SpottedPhrase] { [] }
    }
    private var clock = 100_000.0

    private func speech(_ ms: Int, _ seed: Double = 1, gain: Double = 0.2) -> [Float] {
        (0..<(ms * 16)).map { i in
            let t = Double(i) / 16_000
            let loud = 0.55 + 0.45 * sin(2 * .pi * (2.3 + seed) * t + seed * 2) * sin(2 * .pi * (1.1 + seed / 3) * t)
            return Float(gain * loud * sin(2 * .pi * (180 + 40 * seed) * t))
        }
    }
    private func quiet(_ ms: Int) -> [Float] { [Float](repeating: 0, count: ms * 16) }

    /// What happened, in order. `whole`: what the second recognizer makes of it, `after` ms; nil: there is none.
    private func run(_ sounds: [[Float]], phrase: SpottedPhrase? = nil, whole: String? = nil, after: Double = 700, answer: String? = nil, her sound: [Float] = []) -> [String] {
        let spot = Spot()
        spot.says = phrase.map { [$0] } ?? []
        let ears = ControlEars(spotter: spot) { [unowned self] in self.clock }
        var log: [String] = []
        var due: [(Double, () -> Void)] = []
        if let whole { ears.transcribe = { [unowned self] _, _, done in due.append((self.clock + after, { done(whole) })) } }
        ears.onControl = { log.append("\($0.means.rawValue) by \($0.by)") }
        ears.onPause = { log.append("pause") }
        ears.onResume = { log.append("resume") }
        ears.onUnsure = { _ in log.append("unsure") }
        ears.onHush = { log.append("hush") }
        ears.onGoOn = { log.append("go on") }
        ears.onWords = { log.append("words \($0)") }
        if let answer {
            ears.her.next(now: clock)
            ears.her.said(answer, samples: sound, rate: 16_000, now: clock)
        }
        ears.start()
        let all = Array(sounds.joined())
        for at in stride(from: 0, to: all.count, by: 320) {
            clock += 20
            ears.push(Array(all[at..<min(all.count, at + 320)]))
            let now = due.filter { $0.0 <= clock }
            due.removeAll { $0.0 <= clock }
            now.forEach { $0.1() }
        }
        return log
    }
    private func at(_ means: SpottedPhrase.Means, _ first: Int = 500, _ last: Int = 700) -> SpottedPhrase { SpottedPhrase(means: means, phrase: means.rawValue.uppercased(), firstMs: first, lastMs: last) }

    func testAWordSaidOnItsOwnCountsAtOnce() {
        let said = [quiet(300), speech(400), quiet(1500)]
        XCTAssertEqual(run(said, phrase: at(.stop), whole: "Up."), ["pause", "stop by small"], "whatever the other makes of it")
        XCTAssertEqual(run(said, phrase: at(.stop)), ["pause", "stop by small"], "and with no other")
        XCTAssertEqual(run(said, phrase: at(.wait), whole: "Stop."), ["pause", "wait by small", "stop by whole"])
        XCTAssertEqual(run(said, phrase: at(.none), whole: "Don't stop."), [])
        XCTAssertEqual(run(said, whole: "Stop."), ["stop by whole"], "missed by the small one")
        XCTAssertEqual(run(said, phrase: at(.go), whole: "Go on."), ["go by whole"])
    }

    func testInsideMoreWordsTheWorkWaitsForTheWhole() {
        let long = [quiet(300), speech(1500), quiet(1800)]
        XCTAssertEqual(run(long, phrase: at(.stop), whole: "The stop button is red."), ["pause", "resume"])
        XCTAssertEqual(run(long, phrase: at(.stop), whole: "Stop the payment to Dana."), ["pause", "stop by whole"])
        XCTAssertEqual(run(long, phrase: at(.stop, 1500, 1600), whole: ""), ["pause", "unsure"], "nobody can tell: it stays held")
        XCTAssertEqual(run(long, phrase: at(.stop, 1500, 1600)), ["pause", "unsure"], "nor when nobody hears the whole")
        XCTAssertEqual(run(long, phrase: at(.stop, 1100, 1200)), ["pause", "stop by small"], "but a word near the start then counts: Maya, stop")
        XCTAssertEqual(run(long, phrase: at(.stop, 1100, 1200), whole: ""), ["pause", "unsure"])
        XCTAssertEqual(run(long + [quiet(1500)], phrase: at(.stop, 1100, 1200), whole: "Maya, stop.", after: 9000), ["pause", "stop by small"], "a recognizer that does not answer is not waited for")
        XCTAssertEqual(run(long + [quiet(1500)], phrase: at(.stop, 1100, 1200), whole: "The stop button is red.", after: 1200), ["pause", "resume"])
    }

    func testOverHer() {
        let hers = speech(8000, 2)
        let answer = "The report is ready and saved."
        let words = run([quiet(500), speech(900, 5), quiet(1500)], whole: "Actually the other file.", answer: answer, her: hers)
        XCTAssertEqual(words, ["hush", "words Actually the other file."])
        XCTAssertEqual(run([quiet(500), speech(300, 5), quiet(1500)], whole: "", answer: answer, her: hers), ["hush", "go on"], "a cough: she goes on")
        XCTAssertEqual(run([quiet(500), speech(400, 5), quiet(1500)], phrase: at(.stop), whole: "Stop.", answer: answer, her: hers).filter { $0 != "pause" }, ["hush", "stop by small"])
        XCTAssertEqual(run([quiet(500), speech(900, 5), quiet(1500)], answer: answer, her: hers), ["hush", "words "], "nobody hears the whole: a voice all the same")
        // Her own words, 160 ms later in the room, are nobody's.
        let own = speech(900, 2)
        XCTAssertFalse(run([quiet(160), own, quiet(1500)], phrase: at(.stop, 300, 600), whole: "Stop.", answer: "Stop.", her: own).contains { $0.hasPrefix("stop") })
        XCTAssertTrue(run([quiet(160), speech(500, 5), quiet(1500)], phrase: at(.stop), whole: "Stop.", answer: "Stop.", her: own).contains("stop by small"), "the person's, while she says the same word")
    }

    func testClosedNothingCounts() {
        let ears = ControlEars(spotter: nil) { [unowned self] in self.clock }
        var got = 0
        var done: ((String?) -> Void)?
        ears.transcribe = { _, _, d in done = d }
        ears.onControl = { _ in got += 1 }
        ears.start()
        let all = quiet(300) + speech(400) + quiet(600)
        for at in stride(from: 0, to: all.count, by: 320) { clock += 20; ears.push(Array(all[at..<min(all.count, at + 320)])) }
        ears.stop()
        done?("Stop.")
        XCTAssertEqual(got, 0)
    }
}

/// The real small recognizer, where its libraries are (KEYWORDS_LIB, KEYWORDS_MODEL, KEYWORDS_CLIPS: CI sets them).
final class KeywordSpotterTests: XCTestCase {
    func testClips() throws {
        let env = ProcessInfo.processInfo.environment
        guard let lib = env["KEYWORDS_LIB"], let model = env["KEYWORDS_MODEL"], let clips = env["KEYWORDS_CLIPS"] else { throw XCTSkip("the small recognizer's libraries are not here") }
        let t0 = Date()
        let spot = try KeywordSpotter(libraries: URL(fileURLWithPath: lib), model: URL(fileURLWithPath: model))
        print("the small recognizer: ready after \(Int(Date().timeIntervalSince(t0) * 1000)) ms")
        var late: [Int] = [], cost = 0.0, played = 0.0
        for (file, want) in [("stop-0", "stop"), ("stop-2", "stop"), ("wait-1", "wait"), ("stop-5", "stop"), ("none-0", ""), ("none-2", "")] {
            let samples = try ClipReader.samples(URL(fileURLWithPath: clips).appendingPathComponent("lj-\(file).wav"))
            var clock = 0.0
            let ears = ControlEars(spotter: spot) { clock }
            var got: [ControlEars.Taken] = []
            ears.onControl = { got.append($0) }
            ears.transcribe = { _, _, _ in } // slower than the word: it is the small one's to say
            ears.start()
            let all = [Float](repeating: 0, count: 8000) + samples + [Float](repeating: 0, count: 16_000)
            for at in stride(from: 0, to: all.count, by: 1600) {
                clock += 100
                let began = Date()
                ears.push(Array(all[at..<min(all.count, at + 1600)]))
                cost += Date().timeIntervalSince(began)
            }
            played += Double(all.count) / 16_000
            ears.stop()
            XCTAssertEqual(got.map(\.means.rawValue), want.isEmpty ? [] : [want], file)
            if let g = got.first { late.append(Int(g.at - g.wordEndAt)) }
        }
        print("the small recognizer: \(late) ms after the word; \(Int(cost / played * 100)) % of one core while somebody speaks")
        XCTAssertLessThan(late.max() ?? 0, 1000)
    }
}
