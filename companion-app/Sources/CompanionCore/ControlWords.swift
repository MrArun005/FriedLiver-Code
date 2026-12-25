import Foundation

/// "Stop", "wait", "go on" in what was heard: the same words and rules as companion-cross/src/ears.js controlWord
/// (Tests/CompanionCoreTests/ControlTests.swift has the same lists as its test/ears.js).
public enum ControlWords {
    public typealias Means = SpottedPhrase.Means

    private static let around: Set<String> = ["um", "umm", "uh", "uhh", "erm", "er", "hmm", "hm", "mm", "mmm", "ah", "eh", "oh", "okay", "ok", "no", "nope", "please", "now", "hey", "actually", "just", "right", "oops", "maya",
                                              "mya", "maia", "but", "so", "well", "yeah", "yes", "alright", "look", "and"]
    private static let stops: Set<String> = ["stop", "cancel", "abort", "halt", "stop it", "stop that", "stop this", "stop everything", "stop working", "cancel it", "cancel that", "cancel this", "cancel everything", "never mind", "nevermind",
                                             "stop talking", "be quiet", "quiet", "shut up", "stop now", "stop there"]
    private static let goes: Set<String> = ["go on", "carry on", "continue", "keep going", "resume"] // not "go ahead": that is a yes to a card
    private static let beginsStop = "^(?:stop|cancel|abort|halt|never ?mind)(?: |$)"
    private static let beginsWait = "^(?:wait|pause|hold (?:on|it|up|that|off|everything)|hang on|(?:just )?(?:a|one) (?:second|sec|moment|minute)|give me a (?:second|sec|moment|minute)|not yet)(?: |$)"
    /// "Don't send it!": held, since what it is about may be the next step. Not "don't stop", nor what is only talk.
    private static let beginsDont = "^(?:do not|don't|dont)(?! (?:stop|wait|pause|cancel|worry|forget|mind|know|think|you|we|i|they)\\b)(?: |$)"
    /// Commands about something else, not the work: the timer, the music.
    private static let own = "^(?:cancel|stop|clear|end|kill)(?: the| my)? timer$|^(?:pause|stop|play|resume|unpause|continue)(?: the| my)? (?:music|song|track|playback|audio)$"

    static func words(_ text: String) -> [String] {
        text.replacingOccurrences(of: "\u{2019}", with: "'").replacingOccurrences(of: "\u{2018}", with: "'")
            .lowercased().folding(options: .diacriticInsensitive, locale: nil)
            .split { !$0.isLetter && !$0.isNumber && $0 != "'" }
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "'")) }.filter { !$0.isEmpty }
    }

    private static func has(_ s: String, _ pattern: String) -> Bool { s.range(of: pattern, options: .regularExpression) != nil }

    /// Only "Maya", "okay" and the like: what was said to her comes next.
    public static func onlyAround(_ text: String) -> Bool { words(text).allSatisfy(around.contains) }

    /// The words in what was heard; none when it is only a sound, or one of a recognizer's words for a noise.
    public static func real(_ text: String) -> [String] {
        let noise: Set<String> = ["um", "umm", "uh", "uhh", "erm", "er", "hmm", "hm", "mm", "mmm", "ah", "eh", "oh"]
        let w = words(text).filter { !noise.contains($0) }
        return ["you", "thank you", "thanks for watching", "bye", "the", "so", "i", "a"].contains(w.joined(separator: " ")) ? [] : w
    }

    static func clause(_ clause: String) -> Means? {
        var w: [String] = []
        for x in words(clause) where x != w.last { w.append(x) }
        while let first = w.first, around.contains(first) { w.removeFirst() }
        while w.count > 1, let last = w.last, around.contains(last), !stops.contains(w.joined(separator: " ")) { w.removeLast() }
        guard !w.isEmpty else { return nil }
        if w.count > 1, w[0] == "wait", stops.contains(w.dropFirst().joined(separator: " ")) { return .stop } // "wait, cancel"
        let said = w.joined(separator: " ")
        if stops.contains(said) { return .stop }
        if goes.contains(said) { return .go }
        if has(said, own) || NotesCommand(said) != nil || Talk.ends(said) { return nil }
        if has(said, beginsStop) { return .stop }
        return has(said, beginsWait) || has(said, beginsDont) ? .wait : nil
    }

    /// `.stop` when any clause is one, else `.wait` when any is, `.go` only when nothing else was said with it, else nil.
    /// `only`: said to her, so a stop with a request after it ("Stop. Open Notes instead") is that request's too.
    public static func means(_ text: String, only: Bool = false) -> Means? {
        let all = text.replacingOccurrences(of: "^\\s*my a(?=\\s)", with: "Maya", options: [.regularExpression, .caseInsensitive])
        if has(all.lowercased(), "^\\W*no\\W+no\\W+no\\W*$") { return .wait }
        let clauses = all.replacingOccurrences(of: "[.!?;,…\\n]+|\\s[-–—]\\s", with: "\n", options: .regularExpression)
            .split(separator: "\n").map(String.init).filter { words($0).contains { !around.contains($0) } }
        let means = clauses.map(clause)
        if means.contains(.stop) {
            let more = means.contains(nil) || clauses.contains { words($0).contains("and") || words($0).contains("then") }
            return only && more ? nil : .stop
        }
        if means.contains(.wait) { return .wait }
        return !means.isEmpty && means.allSatisfy { $0 == .go } ? .go : nil
    }

    /// Her name is in it: "Maya, go on".
    public static func named(_ text: String) -> Bool { words(text).contains { ["maya", "mya", "maia"].contains($0) } || has(text.lowercased(), "\\bmy a\\b") }
}
