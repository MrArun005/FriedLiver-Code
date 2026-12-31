import XCTest
@testable import CompanionCore

/// Maya's voice on the Mac: the text → phonemes → ids pipeline must give what the Windows and Linux Companion give
/// (companion-cross/src/maya-g2p.js, maya-rules.js, maya.js). Every expected value here was made by running those
/// modules in node on the same input, with the same small dictionary, so a difference is a porting mistake.
final class MayaTests: XCTestCase {
    /// The dictionary the fixtures were made with: new Lexicon(golds, silvers) in maya-g2p.js.
    private let lexicon = MayaLexicon(golds: [
        "hello": .one("həlˈO"), "world": .one("wˈɜɹld"), "the": .one("ðə"), "cat": .one("kˈæt"), "walk": .one("wˈɔk"),
        "want": .one("wˈɑnt"), "P": .one("pˈi"), "D": .one("dˈi"), "F": .one("ˈɛf"), "to": .one("tʊ"),
        "read": .many(["DEFAULT": "ɹˈid", "None": "ɹˈɛd"]), "box": .one("bˈɑks"), "it": .one("ɪt"), "is": .one("ɪz"), "paris": .one("pˈæɹɪs"),
    ], silvers: ["city": .one("sˈɪTi")])

    func testPhonemesMatchTheJS() {
        let cases: [(String, String)] = [
            ("Hello world.", "həlˈO wˈɜɹld."),
            ("The cat walks to the box.", "ðə kˈæt wˈɔks tə ðə bˈɑks."),
            ("Hello, PDF walked; cats wanted it!", "həlˈO, pˌidˌiˈɛf wˈɔkt; kˈæts wˈɑntᵻd ɪt!"),
            ("Reading the city in Paris.", "ɹˈidɪŋ ðə sˈɪTi ɪn pˈæɹɪs."),
            ("Is it read?", "ˌɪz ɪt ɹˈɛd?"),
            ("hello hello hello", "həlˈO həlˈO həlˈO"),
        ]
        for (text, want) in cases { XCTAssertEqual(lexicon.phonemize(text), want, text) }
    }

    func testIdsMatchTheJS() {
        XCTAssertEqual(MayaTokens.ids(lexicon.phonemize("Hello world.")), [0, 50, 83, 54, 156, 31, 16, 65, 156, 87, 123, 54, 46, 4, 0])
        XCTAssertEqual(MayaTokens.ids(lexicon.phonemize("Is it read?")), [0, 157, 102, 68, 16, 102, 62, 16, 123, 156, 86, 46, 6, 0])
        XCTAssertEqual(MayaTokens.ids(lexicon.phonemize("Hello, PDF walked; cats wanted it!")),
                       [0, 50, 83, 54, 156, 31, 3, 16, 58, 157, 51, 46, 157, 51, 156, 86, 48, 16, 65, 156, 76, 53, 62, 1, 16, 53, 156, 72,
                        62, 61, 16, 65, 156, 69, 56, 62, 177, 46, 16, 102, 62, 5, 0])
        // A symbol the model does not know is left out; the combining tilde is one id of its own.
        XCTAssertEqual(MayaTokens.ids("a\u{0303}#"), [0, 43, 17, 0])
    }

    func testStressMatchesTheJS() {
        XCTAssertEqual(MayaLexicon.applyStress("həlˈO", -2), "həlO")
        XCTAssertEqual(MayaLexicon.applyStress("həlˈO", -1), "həlˌO")
        XCTAssertEqual(MayaLexicon.applyStress("kæt", 0), "kˌæt")
        XCTAssertEqual(MayaLexicon.applyStress("kæt", 2), "kˈæt")
        XCTAssertEqual(MayaLexicon.applyStress("bˌɑks", 1), "bˈɑks")
        XCTAssertEqual(MayaLexicon.applyStress("mm", 0), "mm")
        XCTAssertNil(MayaLexicon.applyStress(nil, 1))
    }

    func testNumbersMatchTheJS() {
        let cardinals: [(Int, String)] = [(0, "zero"), (7, "seven"), (19, "nineteen"), (42, "forty-two"), (100, "one hundred"),
            (2450, "two thousand four hundred fifty"), (1_000_001, "one million one"),
            (123_456_789, "one hundred twenty-three million four hundred fifty-six thousand seven hundred eighty-nine")]
        for (n, want) in cardinals { XCTAssertEqual(MayaText.cardinal(n), want) }
        let ordinals: [(Int, String)] = [(1, "first"), (2, "second"), (3, "third"), (5, "fifth"), (12, "twelfth"), (20, "twentieth"),
            (21, "twenty-first"), (100, "one hundredth")]
        for (n, want) in ordinals { XCTAssertEqual(MayaText.ordinal(n), want) }
        let years: [(Int, String)] = [(1984, "nineteen eighty-four"), (2026, "twenty twenty-six"), (2005, "two thousand five"),
            (1900, "nineteen hundred"), (1907, "nineteen oh seven")]
        for (n, want) in years { XCTAssertEqual(MayaText.year(n), want) }
    }

    /// Only 0-9 are read as numbers, as in the JS: Devanagari, Arabic and full-width digits are left as they are.
    func testOtherScriptsDigitsAreLeftAsTheJSLeavesThem() {
        for text in ["Meet at १०:३०.", "Meet at ١٠:٣٠.", "Meet at １０:３０.", "Meet at १०:३० pm.", "It costs ₹५००.", "It costs $５.",
                     "Up ５０%.", "In १९८४ or ２０２６.", "The ５th."] {
            XCTAssertEqual(MayaText.normalize(text), text)
            _ = lexicon.chunks(text) // and saying it does not crash
        }
        XCTAssertEqual(MayaText.normalize("Rows ３-４ and 3-4."), "Rows ３-４ and three to four.")
        XCTAssertEqual(MayaText.normalize("At 10:30 pm, 10:05, ₹500, 1984, the 1990s."),
                       "At ten thirty P M, ten oh five, five hundred rupees nineteen eighty-four, the nineteen nineties.")
    }

    func testCodeBlocksAreNotRead() {
        XCTAssertEqual(MayaText.normalize("Run this:\n```sh\nnpm install\n```\nThen wait."), "Run this:. Then wait.")
    }

    func testOpeningClause() {
        let intro = "I've saved your changes,"
        let tail = "and the updated report is ready for review."
        let text = intro + " " + tail
        XCTAssertEqual(MayaText.sentences(text), [intro, tail])
        XCTAssertEqual(lexicon.chunks(text).first?.phonemes.last, ".")
        XCTAssertEqual(MayaText.sentences("Done. " + text), ["Done.", text])
        for short in ["Yes, your new report is ready for review.", "The report is ready for review, finally."] {
            XCTAssertEqual(MayaText.sentences(short), [short])
        }
    }

    func testSentencesMatchTheJS() {
        XCTAssertEqual(MayaText.sentences("First one. Second one! Third?"), ["First one.", "Second one!", "Third?"])
        XCTAssertEqual(MayaText.sentences("A long sentence that goes on and on, with a clause here, and another clause there, then the last bit of it all."),
                       ["A long sentence that goes on and on,", "with a clause here, and another clause there, then the last bit of it all."])
    }

    func testSpellingRulesMatchTheJS() {
        let cases: [(String, String)] = [("frobnicate", "fɹˈɑbnɪkAt"), ("zorblax", "zˈɔɹbləks"), ("vitamin", "vˈɪtəmɪn"),
            ("relocation", "ɹilˈOkAʃən"), ("kubectl", "kjˈubɛktl"), ("squish", "skwˈɪʃ"), ("tremendity", "tɹɛmˈɛndɪti")]
        for (word, want) in cases { XCTAssertEqual(MayaRules.spell(word), want, word) }
    }

    func testStyleRowFollowsTheLength() {
        let voice = (0..<(256 * 4)).map(Float.init)
        XCTAssertEqual(MayaTokens.style(voice, count: 3).first, 256)
        XCTAssertEqual(MayaTokens.style(voice, count: 5).first, 768)
        XCTAssertEqual(MayaTokens.style(voice, count: 100).first, 768)
        XCTAssertEqual(MayaTokens.style(voice, count: 1).first, 0)
        XCTAssertEqual(MayaTokens.style(voice, count: 3).count, 256)
    }

    func testChunksAreSentencesWithinTheModelsLength() {
        let pieces = lexicon.chunks("Hello world. Is it read?")
        XCTAssertEqual(pieces.map(\.text), ["Hello world.", "Is it read?"])
        XCTAssertEqual(pieces.map(\.phonemes), ["həlˈO wˈɜɹld.", "ˌɪz ɪt ɹˈɛd?"])
    }

    func testAGreetingIsAPieceOfItsOwnAndTheFirstPieceIsShort() {
        for t in ["Hi, I'm Maya.", "Hi, I am Maya.", "Hello, I'm Maya."] {
            let pieces = lexicon.chunks(t)
            XCTAssertEqual(pieces.map(\.greeting), [true, false], t)
        }
        for t in ["Hi, please open it.", "Hi.", "He said hi, I think."] { XCTAssertFalse(lexicon.chunks(t).contains { $0.greeting }, t) }
        XCTAssertEqual(lexicon.chunks("The total of the five prices is four thousand two hundred and ten, and the sheet is saved as costs in your folder.").first?.text, "The total of the five prices")
        XCTAssertEqual(lexicon.chunks("Done. The report is saved in your Documents folder.").map(\.text), ["Done.", "The report is saved in your Documents folder."])
        // About a third of a second between the words, whatever quiet the model leaves around them.
        let word = [Float](repeating: 0.2, count: 2400), quiet = [Float](repeating: 0, count: 12_000)
        let hi = MayaPause.trimmed(quiet + word + quiet, greeting: true, afterGreeting: false)
        let name = MayaPause.trimmed(quiet + word + quiet, greeting: false, afterGreeting: true)
        XCTAssertEqual(hi.reversed().prefix { $0 == 0 }.count + name.prefix { $0 == 0 }.count, 350 * 24)
    }

    func testThePinnedFilesAreTheOnesTheOtherCompanionsUse() {
        XCTAssertEqual(MayaFiles.commit, "1939ad2a8e416c0acfeecc08a694d14ef25f2231")
        XCTAssertEqual(MayaFiles.model.sha256, "ba4527a874b42b21e35f468c10d326fdff3c7fc8cac1f85e9eb6c0dfc35c334a")
        XCTAssertEqual(MayaFiles.voice.bytes, 522_240)
        XCTAssertTrue(MayaFiles.all.allSatisfy { $0.url.scheme == "https" && $0.url.absoluteString.contains($0.name) })
    }
}
