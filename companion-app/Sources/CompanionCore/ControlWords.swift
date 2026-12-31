import Foundation

/// "Stop", "wait", "go on" in what was heard: the same words and rules as companion-cross/src/ears.js controlWord
/// (Tests/CompanionCoreTests/ControlTests.swift has the same lists as its test/ears.js).
public enum ControlWords {
    public typealias Means = SpottedPhrase.Means

    private static let around: Set<String> = ["um", "umm", "uh", "uhh", "erm", "er", "hmm", "hm", "mm", "mmm", "ah", "eh", "oh", "okay", "ok", "no", "nope", "please", "now", "hey", "actually", "just", "right", "oops", "maya",
                                              "mya", "maia", "but", "so", "well", "yeah", "yes", "alright", "look", "and"]
    private static let stops: Set<String> = ["stop", "cancel", "abort", "halt", "stop it", "stop that", "stop this", "stop everything", "stop working", "cancel it", "cancel that", "cancel this", "cancel everything", "never mind", "nevermind",
                                             "stop talking", "be quiet", "quiet", "shut up", "stop now", "stop there", "enough", "that's enough", "thats enough", "that is enough", "quit", "quit it", "quit that"]
    private static let goes: Set<String> = ["go on", "carry on", "continue", "keep going", "resume"] // not "go ahead": that is a yes to a card
    private static let beginsStop = "^(?:stop|cancel|abort|halt|never ?mind)(?: |$)"
    private static let beginsWait = "^(?:wait|pause|freeze$|hold (?:on|it|up|that|off|everything)|hang on|(?:just )?(?:a|one) (?:second|sec|moment|minute)|give me a (?:second|sec|moment|minute)|not yet)(?: |$)"
    /// "Don't send it!": held, since what it is about may be the next step. Not "don't stop", nor what is only talk.
    private static let beginsDont = "^(?:do not|don't|dont)(?! (?:stop|wait|pause|cancel|worry|forget|mind|know|think|you|we|i|they)\\b)(?: |$)"
    /// The same asked for in more words: "Can you stop?", "I said wait". What follows is the word, or no word at all.
    private static let asked = "^(?:(?:can|could|will|would) you(?: please| just| maybe)*|(?:i|we) (?:said|say|told you to|want you to|need you to|would like you to)|(?:i'd|we'd) like you to|i'm (?:telling|asking) you to|let's|lets|let us) "
    /// "You can stop now": said of many things ("You can cancel any time", a television), so only with nothing more after it.
    private static let told = "^(?:i think )?you (?:can|could|should|must|may|have to|need to|ought to|better)(?: please| just)* "
    private static let alone = "^(?:(?:stop|cancel|wait|pause|hold on|hang on|hold it|quit)(?: (?:it|that|this|please|here|there|now|right now|(?:for )?(?:a|one) (?:second|sec|moment|minute)|with that|doing (?:it|that|this)))*|never ?mind)$"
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

    private static func hersToDo(_ said: String) -> Bool { has(said, own) || NotesCommand(said) != nil || Talk.ends(said) }
    private static func parts(_ text: String) -> [String] {
        text.replacingOccurrences(of: "[.!?;,…\\n]+|\\s[-–—]\\s", with: "\n", options: .regularExpression).split(separator: "\n").map(String.init)
    }

    static func clause(_ clause: String, only: Bool = false) -> Means? {
        var w: [String] = []
        for x in words(clause) where x != w.last { w.append(x) }
        while let first = w.first, around.contains(first) { w.removeFirst() }
        while w.count > 1, let last = w.last, around.contains(last), !stops.contains(w.joined(separator: " ")) { w.removeLast() }
        guard !w.isEmpty else { return nil }
        if w.count > 1, w[0] == "wait", stops.contains(w.dropFirst().joined(separator: " ")) { return .stop } // "wait, cancel"
        let said = w.joined(separator: " ")
        if stops.contains(said) { return .stop }
        if goes.contains(said) { return .go }
        if let r = said.range(of: asked, options: .regularExpression) ?? said.range(of: told, options: .regularExpression) {
            let rest = String(said[r.upperBound...])
            if only || has(said, told), !has(rest, alone) { return nil }
            let means = ControlWords.clause(rest)
            return means == .go ? nil : means
        }
        if hersToDo(said) { return nil }
        if has(said, beginsStop) { return .stop }
        return has(said, beginsWait) || has(said, beginsDont) ? .wait : nil
    }

    /// `.stop` when any clause is one, else `.wait` when any is, `.go` only when nothing else was said with it, else nil.
    /// `only`: said to her, so a stop with a request after it ("Stop. Open Notes instead") is that request's too.
    public static func means(_ text: String, only: Bool = false) -> Means? {
        let all = text.replacingOccurrences(of: "^\\s*my a(?=\\s)", with: "Maya", options: [.regularExpression, .caseInsensitive])
        if has(all.lowercased(), "^\\W*no\\W+no\\W+no\\W*$") { return .wait }
        let clauses = parts(all).filter { words($0).contains { !around.contains($0) } }
        let means = clauses.map { clause($0, only: only) }
        if means.contains(.stop) {
            let more = means.contains(nil) || clauses.contains { words($0).contains("and") || words($0).contains("then") }
            return only && more ? nil : .stop
        }
        if means.contains(.wait) { return .wait }
        return !means.isEmpty && means.allSatisfy { $0 == .go } ? .go : nil
    }

    public enum Spotted: Equatable { case nothing, ask, word(Means) }
    /// What the words ask for where the small recognizer heard "stop" or "wait" in the same sound: as `means`, also for what
    /// a recognizer makes of those words ("Top.", "Weight."); `.ask` when one of them is there and it is not plain what was
    /// meant ("he told me to stop"); `.nothing` when it is plainly nothing of the kind ("don't stop", "a bus stop").
    public static func spotted(_ text: String) -> Spotted {
        let heard = text.replacingOccurrences(of: "\\b(?:top|stopp|stopped it)\\b", with: "stop", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "\\b(?:weight|waite|wade)\\b", with: "wait", options: [.regularExpression, .caseInsensitive])
        if let m = means(heard), m == .stop || m == .wait { return .word(m) }
        // "Stop the music" is plain too: hers to do, and none of the work's.
        let w = parts(heard).filter { !hersToDo(words($0).filter { !around.contains($0) }.joined(separator: " ")) }.flatMap(words)
        for (i, x) in w.enumerated() where ["stop", "cancel", "wait", "hold"].contains(x) && !noOrder(x, i > 0 ? w[i - 1] : "", i > 1 ? w[i - 2] : "") { return .ask }
        return .nothing
    }

    /// "Don't stop", "can't wait", "the stop button", "the next stop", "on hold".
    private static func noOrder(_ word: String, _ before: String, _ first: String) -> Bool {
        let a: Set<String> = ["a", "an", "the", "my", "our", "your", "his", "her", "their", "no"]
        let kinds: Set<String> = ["bus", "next", "last", "first", "full", "pit", "train", "tram", "short", "long", "quick"]
        if a.contains(before) || (a.contains(first) && kinds.contains(before)) || before == "bus" { return true }
        if ["don't", "dont", "never", "not", "doesn't", "didn't", "won't"].contains(before) { return true }
        return word == "wait" ? ["can't", "cant", "cannot", "couldn't"].contains(before) : word == "hold" && before == "on"
    }

    /// Her name is in it: "Maya, go on".
    public static func named(_ text: String) -> Bool { words(text).contains { ["maya", "mya", "maia"].contains($0) } || has(text.lowercased(), "\\bmy a\\b") }
}
