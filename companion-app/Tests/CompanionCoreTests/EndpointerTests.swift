import Foundation
import XCTest
@testable import CompanionCore

/// The end of speech by the sound (Endpointer), on made-up sound at 16 kHz: the same cases as the Windows Companion's
/// companion-cross/test/whisper-logic.js and test/voice-linux.js for vad.js, and the pauses a person makes mid-request.
final class EndpointerTests: XCTestCase {
    /// A 440 Hz tone (RMS about amplitude / √2), or a faint hiss (RMS 2) when not loud, as the Windows tests make it.
    private func sound(_ ms: Int, loud: Bool, amplitude: Double = 8000) -> [Int16] {
        let n = ms * Endpointer.rate / 1000
        return (0..<n).map { i in
            loud ? Int16((amplitude * sin(2 * Double.pi * 440 * Double(i) / Double(Endpointer.rate))).rounded()) : Int16(i % 7 - 3)
        }
    }

    private func tone(_ ms: Int, rms: Double) -> [Int16] { sound(ms, loud: true, amplitude: rms * 2.0.squareRoot()) }

    /// Pushed in pieces as the microphone hands them over: 50 ms as on Windows, or 341 samples (a 1024-frame buffer at
    /// 48 kHz once converted), which never lines up with a 20 ms frame.
    private func feed(_ ep: inout Endpointer, _ parts: [[Int16]], piece: Int = 800) -> [Endpointer.Event] {
        let all = parts.flatMap { $0 }
        var events: [Endpointer.Event] = []
        var at = 0
        while at < all.count {
            events += ep.push(all[at..<min(all.count, at + piece)])
            at += piece
        }
        return events
    }

    func testSpeechAPauseMoreSpeechTheEnd() {
        for piece in [800, 341] {
            var ep = Endpointer(pauseMs: 300, endMs: 1500)
            let evs = feed(&ep, [sound(500, loud: false), sound(800, loud: true), sound(400, loud: false), sound(600, loud: true), sound(1700, loud: false)], piece: piece)
            XCTAssertEqual(evs.map(\.kind), [.start, .pause, .resume, .pause, .end], "pieces of \(piece)")
            XCTAssertLessThanOrEqual(abs(evs[1].atMs - 1600), 40, "the pause 300 ms after the speech (\(evs[1].atMs))")
            XCTAssertLessThanOrEqual(abs(ep.speechEndMs - 2300), 40, "where the speech ended (\(ep.speechEndMs))")
            XCTAssertLessThanOrEqual(abs(evs[4].atMs - (2300 + 1500)), 40, "the end 1.5 s after it (\(evs[4].atMs))")
            let kept = ep.speech()!
            let keptMs = kept.count * 1000 / Endpointer.rate
            XCTAssertTrue(keptMs > 1800 && keptMs <= 2400, "the speech with a little before and after (\(keptMs) ms)")
            XCTAssertLessThan(kept.lowerBound, 500 * 16, "it starts before the voice did (the pre-roll)")
        }
    }

    func testSilenceStartsNothing() {
        var ep = Endpointer()
        XCTAssertEqual(feed(&ep, [sound(3000, loud: false)]), [])
        XCTAssertNil(ep.quietMs, "no speech: no quiet after it")
        XCTAssertNil(ep.speech())
        XCTAssertFalse(ep.started)
    }

    func testAShortPauseBetweenWordsIsNotAPause() {
        // 250 ms between words: less than the 300 ms pause, so nothing is checked and nothing ends.
        var ep = Endpointer()
        let evs = feed(&ep, [sound(600, loud: true), sound(250, loud: false), sound(600, loud: true), sound(200, loud: false)])
        XCTAssertEqual(evs.map(\.kind), [.start])
    }

    func testA300msPauseIsAPauseNotTheEnd() {
        var ep = Endpointer()
        let evs = feed(&ep, [sound(600, loud: true), sound(300, loud: false), sound(400, loud: true), sound(1000, loud: false)])
        XCTAssertEqual(evs.map(\.kind), [.start, .pause, .resume, .pause], "a pause (the words may be checked), never the end")
        XCTAssertEqual(evs[1].atMs, 900, "300 ms after the speech")
        XCTAssertEqual(ep.quietMs, 1000)
    }

    func testOneAndAHalfSecondsOfQuietEnds() {
        var ep = Endpointer()
        let evs = feed(&ep, [sound(600, loud: true), sound(1600, loud: false)])
        XCTAssertEqual(evs.map(\.kind), [.start, .pause, .end])
        XCTAssertEqual(evs[2].atMs, 600 + Endpointer.finishedEndMs)
        XCTAssertEqual(ep.quietMs, 1600)
    }

    func testAnUnfinishedThoughtWaitsThreeSeconds() {
        XCTAssertEqual(Endpointer.endMs(after: "Hi please open"), 3000)
        XCTAssertEqual(Endpointer.endMs(after: "open YouTube"), 1500)
        XCTAssertEqual(Endpointer.endMs(after: ""), 3000)

        // The same 2 s pause: the end with the short wait, not with the long one, which ends after 3 s.
        var short = Endpointer(endMs: Endpointer.finishedEndMs)
        XCTAssertEqual(feed(&short, [sound(600, loud: true), sound(2000, loud: false)]).map(\.kind), [.start, .pause, .end])
        var long = Endpointer(endMs: Endpointer.unfinishedEndMs)
        XCTAssertEqual(feed(&long, [sound(600, loud: true), sound(2000, loud: false)]).map(\.kind), [.start, .pause])
        let later = feed(&long, [sound(1100, loud: false)])
        XCTAssertEqual(later.map(\.kind), [.end])
        XCTAssertEqual(later.first?.atMs, 600 + 3000)

        // As VoiceController decides it: "Hi please open… (2 s) …YouTube" is one request, ended 1.5 s after "YouTube".
        var ep = Endpointer()
        var words = "Hi please open"
        var endedAt: Int?
        let check: (Endpointer) -> Void = { ep in
            if endedAt == nil, let q = ep.quietMs, q >= Endpointer.endMs(after: words) { endedAt = ep.nowMs }
        }
        for part in [sound(900, loud: true), sound(2000, loud: false)] { for c in stride(from: 0, to: part.count, by: 1600) { ep.push(part[c..<min(part.count, c + 1600)]); check(ep) } }
        XCTAssertNil(endedAt, "a 2 s pause after “Hi please open” does not end it")
        words = "Hi please open YouTube"
        for part in [sound(700, loud: true), sound(1600, loud: false)] { for c in stride(from: 0, to: part.count, by: 1600) { ep.push(part[c..<min(part.count, c + 1600)]); check(ep) } }
        XCTAssertEqual(endedAt, 900 + 2000 + 700 + 1500, "ended 1.5 s after the last word")
    }

    func testTheNoiseFloorFollowsANoisyRoom() {
        // In a quiet room, a voice at RMS 500 is speech.
        var quietRoom = Endpointer()
        XCTAssertEqual(feed(&quietRoom, [sound(500, loud: false), tone(600, rms: 500)]).map(\.kind), [.start])

        // A room humming at RMS 250 (under 300, so never speech): the floor rises to it, and the same RMS 500 is not
        // speech there; a voice well over the room is, and the hum after it is quiet that ends it.
        var noisy = Endpointer()
        XCTAssertEqual(feed(&noisy, [tone(3000, rms: 250)]), [])
        XCTAssertGreaterThan(noisy.floor, 200, "the floor follows the room (\(noisy.floor))")
        XCTAssertEqual(feed(&noisy, [tone(600, rms: 500)]), [], "as loud as the room's own noise times 3 is not speech")
        let evs = feed(&noisy, [sound(600, loud: true), tone(1600, rms: 250)])
        XCTAssertEqual(evs.map(\.kind), [.start, .pause, .end])
    }

    // MARK: - When a hands-free request is over

    func testARequestIsOverByTheSoundFirst() {
        // Finished words: 1.5 s of quiet by the sound, though the last new words came only 1 s ago (they lag the voice).
        XCTAssertFalse(Endpointer.requestOver(after: "open Notes", soundQuiet: 1.4, fallbackQuiet: 1.0))
        XCTAssertTrue(Endpointer.requestOver(after: "open Notes", soundQuiet: 1.5, fallbackQuiet: 1.0))
        // An unfinished thought: 3 s, by either measure.
        XCTAssertFalse(Endpointer.requestOver(after: "Hi please open", soundQuiet: 2.9, fallbackQuiet: 2.9))
        XCTAssertTrue(Endpointer.requestOver(after: "Hi please open", soundQuiet: 3.0, fallbackQuiet: 1.0))
        XCTAssertTrue(Endpointer.requestOver(after: "Hi please open", soundQuiet: nil, fallbackQuiet: 3.1))
        // The sound never read as speech: the time since the last new words, as before (2.5 s).
        XCTAssertFalse(Endpointer.requestOver(after: "open Notes", soundQuiet: nil, fallbackQuiet: 2.4))
        XCTAssertTrue(Endpointer.requestOver(after: "open Notes", soundQuiet: nil, fallbackQuiet: 2.6))
        // Someone still talking (0 s of quiet by the sound) while the words stalled under 2.5 s: not over.
        XCTAssertFalse(Endpointer.requestOver(after: "open Notes", soundQuiet: 0, fallbackQuiet: 2.0))
    }

    func testTheWakeWordsRequestBeforeAndAfterTheName() {
        // No result holds the name yet (or only the name): 2.5 s without a loud buffer, as always; 12 s at most.
        for after in [nil, "", " "] as [String?] {
            XCTAssertFalse(Endpointer.wakeRequestOver(afterName: after, soundQuiet: 2.0, loudQuiet: 2.4, elapsed: 5))
            XCTAssertTrue(Endpointer.wakeRequestOver(afterName: after, soundQuiet: nil, loudQuiet: 2.6, elapsed: 5))
        }
        XCTAssertTrue(Endpointer.wakeRequestOver(afterName: nil, soundQuiet: 0, loudQuiet: 0, elapsed: 12.1))
        // "Hey Maya, open Notes": over 1.5 s after the voice, not 2.5 s.
        XCTAssertTrue(Endpointer.wakeRequestOver(afterName: "open Notes", soundQuiet: 1.5, loudQuiet: 1.5, elapsed: 4))
        XCTAssertFalse(Endpointer.wakeRequestOver(afterName: "open Notes", soundQuiet: 1.2, loudQuiet: 1.2, elapsed: 4))
        // "Hey Maya, please open the…": the person is thinking; 3 s.
        XCTAssertFalse(Endpointer.wakeRequestOver(afterName: "please open the", soundQuiet: 2.6, loudQuiet: 2.6, elapsed: 4))
        XCTAssertTrue(Endpointer.wakeRequestOver(afterName: "please open the", soundQuiet: 3.0, loudQuiet: 3.0, elapsed: 5))
        XCTAssertTrue(Endpointer.wakeRequestOver(afterName: "please open the", soundQuiet: 0, loudQuiet: 0, elapsed: 12.1))
    }

    // MARK: - Incomplete: whether the words so far are a thought still going

    func testUnfinishedThoughts() {
        for t in ["Hi please open", "cooking channel's most", "open the.", "Hi, please open…", "", "open", "um", "play some", "search for", "go to the", "Hey,", "make me a"] {
            XCTAssertTrue(Incomplete.isUnfinished(t), "unfinished: \(t)")
        }
        for t in ["open YouTube", "most popular video.", "Stop.", "Scroll down.", "Is it done?", "open YouTube, the cooking channel", "Make the button blue!"] {
            XCTAssertFalse(Incomplete.isUnfinished(t), "finished: \(t)")
        }
    }

    func testWhatEndsARequestAtAPause() {
        XCTAssertTrue(Incomplete.endsRequest("Scroll down."))
        XCTAssertTrue(Incomplete.endsRequest("Is it done?"))
        XCTAssertTrue(Incomplete.endsRequest("Open the \"Notes\"."))
        XCTAssertTrue(Incomplete.endsRequest("Say \"hello.\""))
        XCTAssertFalse(Incomplete.endsRequest("Say \"go.\""), "its last word is one a request does not end on")
        XCTAssertFalse(Incomplete.endsRequest("open YouTube"), "no sentence mark: wait for the quiet")
        XCTAssertFalse(Incomplete.endsRequest("open the."), "a full stop where the person only paused")
        XCTAssertFalse(Incomplete.endsRequest("make me a"))
        XCTAssertFalse(Incomplete.endsRequest(""))
    }
}
