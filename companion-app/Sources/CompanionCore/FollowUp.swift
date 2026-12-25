import Foundation

/// Keep Listening (Talk): after an answer the microphone stays open without the name, so anything said in the room is
/// heard too. This decides, for words heard in that window without the wake word, whether they go to the agent or are
/// dropped ("That no one", "atlanta and"). The same rule, word lists and order of checks as the Windows Companion's
/// companion-cross/src/followUp.js `judge`. No AppKit here: tested.
///
/// What it looks at, and why only these (they are what the Mac's listener really gives, VoiceListener.swift):
/// - the words. Both recognizers give them: Speech (on this Mac) and, with Accurate Speech, whisper.cpp for the final.
/// - confidence: taken when a caller has one. The Mac's listener passes none today: it reads only Speech's
///   `bestTranscription.formattedString`, and whisper.cpp is run with `-otxt`, which gives no confidence. The 0.3
///   threshold was chosen for Windows' recognizer.
/// - a closing "?": both write punctuation (Speech with `addsPunctuation`), so a question shows as one.
/// - the name: "Hey Maya, …" (Wake.matchAny), or whisper saying it took the name off the front (`named`).
/// - whether the last answer said was a question (the editor's askLine ends them with "?"): then the next words are
///   the answer ("the blue one", "yes"), not a request.
public enum FollowUp {
    public struct Verdict: Equatable {
        public let send: Bool
        /// Why, by fixed name: empty, named, unsure, answer, filler, stop, command, fragment, request, question,
        /// feedback, not a request.
        public let why: String

        public init(send: Bool, why: String) {
            self.send = send
            self.why = why
        }
    }

    /// Below this confidence the words are dropped (only when the recognizer gives one). A first value: unverified against recordings.
    public static let minConfidence = 0.3
    /// A request needs this many words unless it is a known short command ("stop", "undo", "again").
    public static let minWords = 2

    /// Said before or around a request without changing it: "and make it blue", "okay, now open Chrome".
    static let leading: Set<String> = ["um", "umm", "uh", "uhh", "erm", "er", "hmm", "hm", "mm", "mmm", "ah", "eh", "oh", "okay", "ok", "and", "also", "now", "then", "so", "but", "well", "alright", "right", "actually", "wait", "no", "nope", "yes", "yeah", "yep", "just", "hey", "please", "maybe", "oops", "thanks", "cheers", "great", "perfect", "cool", "nice", "good"]
    /// Only sound, not words.
    static let noise: Set<String> = ["um", "umm", "uh", "uhh", "erm", "er", "hmm", "hm", "mm", "mmm", "ah", "eh", "oh"]
    /// A stop said on its own, as the editor reads it (its isStopPhrase): these must still stop a running request.
    static let stops: Set<String> = ["stop", "cancel", "abort", "halt", "stop it", "stop that", "stop this", "stop everything", "stop working", "cancel it", "cancel that", "cancel this", "cancel everything", "never mind", "nevermind", "enough", "that's enough", "that is enough", "quit", "quit it", "quit that"]
    /// One word that is a whole request (the editor's instant "again" and "more", and the usual short ones).
    static let short: Set<String> = ["stop", "cancel", "abort", "halt", "nevermind", "undo", "redo", "again", "more", "continue", "help"]
    /// The verbs a request starts with ("make it blue", "open Chrome", "scroll down").
    static let verbs: Set<String> = Set("""
        open close quit exit launch start restart run stop cancel make change set turn switch show hide find search look go scroll
        click press tap type write add remove delete create build fix try use move put copy paste cut save send reply read tell give check test
        update rename undo redo play pause resume skip explain help do keep continue repeat install uninstall deploy commit push pull merge revert
        format zoom select call email message schedule remind book take get bring increase decrease raise lower mute unmute maximize minimize
        reload refresh summarize summarise translate describe list sort count compare calculate convert draw plan generate publish upload download
        print share apply accept approve allow deny reject finish wait edit insert replace clear empty reset enable disable connect disconnect
        sign log sync review align center centre resize enlarge shrink highlight navigate visit browse fill submit choose pick drag drop
        mark star pin unpin rewrite refactor debug lint compile clean tidy shorten lengthen bump slow speed
        """.split(whereSeparator: { $0.isWhitespace }).map(String.init))
    /// What a question starts with.
    static let questions: Set<String> = ["what", "what's", "whats", "why", "how", "how's", "where", "where's", "when", "who", "who's", "which", "whose", "is", "isn't", "are", "aren't", "can", "can't", "could", "would", "will", "won't", "do", "does", "doesn't", "did", "didn't", "should", "shall"]
    /// "I want…", "let's…": a request in other words.
    static let asking = #"^(?:i (?:want|need|wanna|would like)|i'd like|we (?:need|want)|let's|lets|let me|let us)\b"#
    /// About what was just done: "it's still red", "that didn't work", "this is wrong".
    static let feedback = #"^(?:it|that|this)(?:'s| is| was)? (?:not|still|wrong|broken|too|missing|better|worse|fine|good|great|perfect|almost|close|empty|blank)\b|^(?:it|that|this) (?:isn't|wasn't|doesn't|didn't|won't|can't|failed|broke|works|worked|looks)\b"#
    /// The editor's instant tab and repeat commands that do not start with a verb ("next tab", "a bit more", "same again").
    static let instant = #"^(?:the )?(?:next|previous|prev|last) (?:tab|song|track|page|one)$|^(?:a (?:little|bit|little bit|lot) |much |some )?more$|^(?:same again|one more time)$"#

    private static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) != nil
    }

    /// Letters and digits (Unicode's L and N), as followUp.js keeps them.
    private static func isWordScalar(_ s: Unicode.Scalar) -> Bool {
        switch s.properties.generalCategory {
        case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
             .decimalNumber, .letterNumber, .otherNumber:
            return true
        default:
            return false
        }
    }

    /// Lower case words, the apostrophe kept ("that's"), any recognizer's curly one made straight, accents taken off.
    static func words(_ text: String) -> [String] {
        let straight = text.replacingOccurrences(of: "\u{2018}", with: "'").replacingOccurrences(of: "\u{2019}", with: "'")
        var flat = String.UnicodeScalarView()
        for s in straight.lowercased().decomposedStringWithCompatibilityMapping.unicodeScalars {
            switch s.properties.generalCategory {
            case .nonspacingMark, .spacingMark, .enclosingMark:
                continue // the accent of a letter: dropped, the letter stays
            default:
                flat.append(isWordScalar(s) || s == "'" ? s : " ")
            }
        }
        return String(flat).split(separator: " ")
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "'")) }
            .filter { !$0.isEmpty }
    }

    /// Whether something said ends with a question ("Which file?", "…the red one or the blue one?”").
    public static func asks(_ text: String) -> Bool {
        matches(text.trimmingCharacters(in: .whitespacesAndNewlines), #"\?["”’)\]]*$"#)
    }

    /**
     Words heard in the window after an answer, without the wake word: go to the agent, or drop them. `confidence`
     (0–1) only when the recognizer gives one; `named`: whisper took the name off the front; `names`: the names that
     wake it; `bare`: the name alone wakes it; `asked`: the last answer said was a question. The Companion's own
     phrases ("that's all", "take notes") are acted on before this (VoiceController).
     */
    public static func judge(_ text: String, confidence: Double? = nil, named: Bool = false, names: [String] = [], bare: Bool = false, asked: Bool = false) -> Verdict {
        let all = words(text)
        if all.isEmpty || all.allSatisfy({ noise.contains($0) }) { return Verdict(send: false, why: "empty") }
        // Said to her by name: as when the wake word starts it, never filtered.
        if named || Wake.matchAny(text, names: names, bare: bare) != nil { return Verdict(send: true, why: "named") }
        if let confidence, confidence.isFinite, confidence < minConfidence { return Verdict(send: false, why: "unsure") }
        // She asked something: the next words are the answer, whatever their shape.
        if asked { return Verdict(send: true, why: "answer") }
        var rest = all
        // "Thank you, now open Notes": the thanks goes, the request stays.
        while let first = rest.first, leading.contains(first) || (first == "thank" && rest.count > 1 && rest[1] == "you") {
            rest.removeFirst(first == "thank" ? 2 : 1)
        }
        if rest.isEmpty { return Verdict(send: false, why: "filler") }
        let said = rest.joined(separator: " ")
        var trimmed = rest
        while trimmed.count > 1, let last = trimmed.last, leading.contains(last) { trimmed.removeLast() }
        if stops.contains(trimmed.joined(separator: " ")) { return Verdict(send: true, why: "stop") }
        if rest.count == 1 {
            return short.contains(rest[0]) || matches(said, instant) ? Verdict(send: true, why: "command") : Verdict(send: false, why: "fragment")
        }
        if rest.count < minWords { return Verdict(send: false, why: "fragment") }
        if matches(said, instant) { return Verdict(send: true, why: "command") }
        if verbs.contains(rest[0]) || matches(said, asking) { return Verdict(send: true, why: "request") }
        if questions.contains(rest[0]) || asks(text) { return Verdict(send: true, why: "question") }
        if matches(said, feedback) { return Verdict(send: true, why: "feedback") }
        return Verdict(send: false, why: "not a request")
    }
}
