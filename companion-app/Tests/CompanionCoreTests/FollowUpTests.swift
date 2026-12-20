import XCTest
@testable import CompanionCore

/// Heard after an answer without the name (FollowUp.judge): background talk is dropped, a follow-up to her goes. The same
/// cases as the Windows Companion's companion-cross/test/run.js for its followUp.js.
final class FollowUpTests: XCTestCase {
    private func send(_ text: String, confidence: Double? = nil, named: Bool = false, bare: Bool = true, asked: Bool = false) -> FollowUp.Verdict {
        FollowUp.judge(text, confidence: confidence, named: named, names: ["Maya"], bare: bare, asked: asked)
    }

    func testTalkInTheRoomIsDropped() {
        // What a live test on Windows sent to the agent from the room, as Windows' recognizer and as whisper write it.
        for t in ["That no one", "atlanta and", "That no one.", "Atlanta and.", "the weather is nice today", "yeah", "okay", "no", "open", "um uh", "", "I told him about it"] {
            XCTAssertFalse(send(t).send, "dropped: \(t) (\(send(t).why))")
        }
        XCTAssertEqual(send("That no one").why, "not a request")
        XCTAssertEqual(send("atlanta and").why, "not a request")
        XCTAssertEqual(send("um uh").why, "empty")
        XCTAssertEqual(send("").why, "empty")
        XCTAssertEqual(send("yeah").why, "filler")
        XCTAssertEqual(send("open").why, "fragment")
    }

    func testFollowUpsToHerGo() {
        // A request, a connector before it, a stop, a question, a word on what was just done.
        for t in ["and make it blue", "now open Chrome", "Now open Chrome.", "stop", "Stop.", "cancel that", "never mind", "okay stop", "undo", "again", "a bit more",
                  "next tab", "scroll down", "thank you, now open Notes", "what time is it", "Is it done?", "can you make it bigger", "I want a dark theme", "let's try again",
                  "that didn\u{2019}t work", "it's still red", "also add a test"] {
            XCTAssertTrue(send(t).send, "sent: \(t) (\(send(t).why))")
        }
        XCTAssertEqual(send("and make it blue").why, "request")
        XCTAssertEqual(send("cancel that").why, "stop")
        XCTAssertEqual(send("stop").why, "stop")
        XCTAssertEqual(send("next tab").why, "command")
        XCTAssertEqual(send("undo").why, "command")
        XCTAssertEqual(send("Is it done?").why, "question")
        XCTAssertEqual(send("that didn\u{2019}t work").why, "feedback")
    }

    func testSaidToHerByNameAlwaysGoes() {
        // Speech's words keep the name; whisper's listener says it took it off the front (named).
        XCTAssertEqual(send("Hey Maya, the blue one"), FollowUp.Verdict(send: true, why: "named"))
        XCTAssertEqual(send("Maya, the blue one"), FollowUp.Verdict(send: true, why: "named"))
        XCTAssertFalse(send("Maya, the blue one", bare: false).send, "the name alone counts only with Name Alone on")
        XCTAssertEqual(send("the blue one", named: true), FollowUp.Verdict(send: true, why: "named"))
    }

    func testAnUnsureRecognizerAndAnAnswerToAQuestion() {
        // Only when a recognizer gives a confidence (the Mac's listener passes none): unsure words are dropped.
        XCTAssertEqual(send("open chrome", confidence: FollowUp.minConfidence - 0.01), FollowUp.Verdict(send: false, why: "unsure"))
        XCTAssertTrue(send("open chrome", confidence: FollowUp.minConfidence).send)
        XCTAssertTrue(send("open chrome", confidence: nil).send)
        // She asked something: the next words are the answer, whatever their shape, but still not when unsure.
        for t in ["the blue one", "yes", "Atlanta"] {
            XCTAssertEqual(send(t, asked: true), FollowUp.Verdict(send: true, why: "answer"), t)
        }
        XCTAssertFalse(send("um", asked: true).send, "only sound is no answer")
        XCTAssertFalse(send("the blue one", confidence: 0.1, asked: true).send)
        XCTAssertTrue(FollowUp.asks("Which file should I open?"))
        XCTAssertTrue(FollowUp.asks("The red one or the blue one?\u{201d} "))
        XCTAssertFalse(FollowUp.asks("Done. The PDF is open."))
        XCTAssertFalse(FollowUp.asks(""))
    }

    func testWordsAreLowerCaseWithTheApostropheKept() {
        XCTAssertEqual(FollowUp.words("That\u{2019}s it, Caf\u{e9}!"), ["that's", "it", "cafe"])
        XCTAssertEqual(FollowUp.words("  'quoted'  -- 42 "), ["quoted", "42"])
    }
}

/// The app in front when the person spoke, sent with the final words for the editor's instant commands.
final class VoiceFrontTests: XCTestCase {
    private func object(_ line: String) -> [String: Any] {
        XCTAssertTrue(line.hasSuffix("\n"))
        XCTAssertFalse(line.dropLast().contains("\n"), "one line")
        return (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any] ?? [:]
    }

    func testTheFinalSaysWhichAppWasInFront() {
        let message = object(VoiceWire.ended(utterance: "m1-1", seq: 2, text: "scroll down", front: "Google Chrome"))
        XCTAssertEqual(message["type"] as? String, "final")
        XCTAssertEqual(message["front"] as? String, "Google Chrome")
        XCTAssertEqual(message["text"] as? String, "scroll down")
        XCTAssertEqual(message["v"] as? Int, 1)
        XCTAssertEqual(object(VoiceWire.ended(utterance: "u", seq: 0, text: "x", to: "Pilot", front: "TextEdit"))["front"] as? String, "TextEdit")
        XCTAssertNil(object(VoiceWire.ended(utterance: "u", seq: 0, text: "x"))["front"], "no app known: no `front`")
        XCTAssertNil(object(VoiceWire.ended(utterance: "u", seq: 0, text: "x", front: ""))["front"])
        XCTAssertNil(object(VoiceWire.partial(utterance: "u", seq: 0, text: "x"))["front"], "partials carry none, as on Windows")
    }

    func testOnlyNamesTheEditorTakes() {
        // The editor's shared/voice.ts takes letters, digits, dot, underscore, space and hyphen, 1–60 characters.
        for name in ["Safari", "Visual Studio Code", "Microsoft Word", "zoom.us", "Caf\u{e9} App", "app_2-x"] {
            XCTAssertEqual(VoiceWire.frontApp(name), name, name)
        }
        for name in ["", "Notepad++", "Tom & Jerry", "App (Beta)", "Line\nbreak", "TextEdit\n", String(repeating: "a", count: 61)] {
            XCTAssertNil(VoiceWire.frontApp(name), name)
        }
        XCTAssertNil(VoiceWire.frontApp(nil))
        XCTAssertEqual(VoiceWire.frontApp(String(repeating: "a", count: 60))?.count, 60)
    }
}
