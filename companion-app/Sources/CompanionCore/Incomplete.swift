import Foundation

/// Whether the words heard so far are a thought still going ("Hi, please open…", "…the most"), so a pause there is the
/// person thinking, not the end of the request: hands-free listening waits longer then (Endpointer.endMs(after:)) and
/// whisper's words at a pause are not taken as the final (VoiceListener). The list and the rule are meant to match the
/// editor's and the Windows Companion's: change them together.
public enum Incomplete {
    /// Words a request does not end on: articles, prepositions, joining words, pronouns that need a noun, verbs that need
    /// what follows, greetings and fillers.
    public static let words: Set<String> = [
        "a", "an", "the", "to", "of", "for", "on", "in", "at", "with", "by", "from", "into", "onto", "about",
        "and", "or", "but", "so", "then",
        "my", "your", "his", "her", "their", "our", "its", "this", "that", "these", "those", "some", "any",
        "is", "are", "was", "were", "be", "can", "could", "would", "will", "should",
        "please", "open", "search", "find", "play", "show", "type", "go", "get", "watch", "like",
        "um", "uh", "er", "hmm", "hi", "hey", "okay", "ok",
        "most", "more", "very", "just", "also",
    ]

    /// True when nothing was said, when one word was said without a sentence mark, or when the last word is one a request
    /// does not end on (`words`), even after a full stop: whisper sometimes puts one where the person only paused.
    public static func isUnfinished(_ text: String) -> Bool {
        let all = text.split(whereSeparator: { $0.isWhitespace }).map(String.init)
        guard let lastWord = all.last else { return true }
        if all.count == 1, !endsSentence(text) { return true }
        return words.contains(bare(lastWord))
    }

    /// Ends with . ? or ! (a closing quote or bracket may follow), as whisper ends a sentence it heard finished.
    public static func endsSentence(_ text: String) -> Bool {
        text.trimmingCharacters(in: .whitespacesAndNewlines).range(of: #"[.?!]["')\]]?$"#, options: .regularExpression) != nil
    }

    /// Words heard at a pause that are the whole request: a finished sentence, not left hanging.
    public static func endsRequest(_ text: String) -> Bool {
        endsSentence(text) && !isUnfinished(text)
    }

    /// A word lowercased, without the punctuation around it ("open," "the." "“most”").
    static func bare(_ word: String) -> String {
        word.lowercased().trimmingCharacters(in: CharacterSet.punctuationCharacters.union(.symbols))
    }
}
