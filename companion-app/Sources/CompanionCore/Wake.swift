import Foundation

/// The wake word: "Hey <name>" starts listening as the voice shortcut does, with a name the person chooses ("Hey
/// FriedLiver" by default; "Hey Thor", "Hey IronMan": any name of one to three words). Off until turned on under
/// Character › Wake Word. Heard on this Mac only. The same rules as companion-cross/src/wake.js on Windows.
public enum Wake {
    public static let defaultName = "FriedLiver"
    /// The greetings that count, as a recognizer may write a quick "hey".
    public static let greetings: Set<String> = ["hey", "hi", "hay", "okay", "ok"]

    /// The name as kept: letters, digits, spaces, an apostrophe or hyphen; 1–30 characters, at most three words; else the default.
    public static func cleanName(_ name: String?) -> String {
        let kept = (name ?? "").precomposedStringWithCanonicalMapping.unicodeScalars.map { s -> String in
            CharacterSet.letters.contains(s) || CharacterSet.decimalDigits.contains(s) || s == "'" || s == "-" || s == " " ? String(s) : " "
        }.joined()
        let flat = kept.split(separator: " ").joined(separator: " ")
        guard !flat.isEmpty, flat.count <= 30, flat.split(separator: " ").count <= 3, flat.unicodeScalars.contains(where: { CharacterSet.letters.contains($0) }) else { return defaultName }
        return flat
    }

    /// "FriedLiver" is also said "Fried Liver", "Iron Man" also "IronMan": the ways a recognizer may write the name.
    public static func nameForms(_ name: String?) -> [String] {
        let n = cleanName(name)
        var spaced = ""
        var previous: Character?
        for ch in n {
            if let p = previous, p.isLowercase, ch.isUppercase { spaced.append(" ") }
            spaced.append(ch)
            previous = ch
        }
        let joined = n.replacingOccurrences(of: " ", with: "").replacingOccurrences(of: "-", with: "")
        var out: [String] = []
        for form in [n, spaced, joined, n.replacingOccurrences(of: "-", with: " ")] where !form.isEmpty && !out.contains(form) { out.append(form) }
        return out
    }

    /// The name it answers to: the person's own name for it (an override) when set, else the chosen character's name,
    /// else FriedLiver. Clearing the override follows the character again.
    public static func effectiveName(override: String?, character: String?) -> String {
        let own = (override ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return own.isEmpty ? cleanName(character) : cleanName(own)
    }

    /// A name too short to be told apart reliably (under 3 letters): what to say, or nil.
    public static func nameWarning(_ name: String?) -> String? {
        let n = cleanName(name)
        return n.filter { $0.isLetter }.count < 3 ? "“\(n)” is short for a wake word and may be missed or heard by mistake; set a longer name under Wake Word › Name." : nil
    }

    /// What the person says: "Hey Thor", or just "Thor" when the name alone wakes it (Wake Word › Name Alone).
    public static func phrase(_ name: String?, bare: Bool = false) -> String { bare ? cleanName(name) : "Hey \(cleanName(name))" }

    /// What the Companion shows while it listens.
    public static func listeningLine(_ name: String?, bare: Bool = false) -> String { "Listening for “\(phrase(name, bare: bare))”" }

    /// Whether a name may wake it alone, without "hey": at least 4 letters, so a short word said in passing does not.
    public static func bareAllowed(_ name: String?) -> Bool { cleanName(name).filter { $0.isLetter }.count >= 4 }

    private static func fold(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US")) }

    /// The words of a text with where each ends (letters, digits and apostrophes).
    private static func tokens(_ text: String) -> [(word: String, end: String.Index)] {
        var out: [(String, String.Index)] = []
        var start: String.Index?
        var i = text.startIndex
        func isWordChar(_ c: Character) -> Bool { c.isLetter || c.isNumber || c == "'" || c == "’" }
        while i < text.endIndex {
            if isWordChar(text[i]) {
                if start == nil { start = i }
            } else if let s = start {
                out.append((fold(String(text[s..<i])), i))
                start = nil
            }
            i = text.index(after: i)
        }
        if let s = start { out.append((fold(String(text[s..<text.endIndex])), text.endIndex)) }
        return out
    }

    /**
     What came after "hey <name>" in what was heard (the last time it was said): the request when it was said in one
     breath ("Hey Thor, open Notes" → "open Notes"), "" for the wake word alone, nil when it is not there.
     */
    /**
     Which of several names was said after a greeting, the last time one was, and what came after it: the Companion's
     own name and the editor's named agents (docs/WORKFORCE.md) all wake it ("Hey Pilot, …"). The longer of two names
     that start alike wins ("Max Two" over "Max"). The same as companion-cross/src/wake.js matchWakeAny.
     */
    public static func matchAny(_ text: String, names: [String], bare: Bool = false) -> (name: String, rest: String)? {
        var best: (name: String, rest: String)?
        var seen = Set<String>()
        for name in names.map({ cleanName($0) }) where seen.insert(name).inserted {
            guard let rest = match(text, name: name, bare: bare) else { continue }
            if best == nil || rest.count < best!.rest.count { best = (name, rest) }
        }
        return best
    }

    /// With bare (the name alone wakes it), the name as the first words heard counts too ("Jarvis, open Notes"), never
    /// a name in the middle of a sentence ("I told Jarvis"); the same as companion-cross/src/wake.js matchWake.
    public static func match(_ text: String, name: String?, bare: Bool = false) -> String? {
        let words = tokens(text)
        let forms = nameForms(name).map { tokens($0).map { $0.word } }.filter { !$0.isEmpty }
        var end: String.Index?
        for i in words.indices where greetings.contains(words[i].word) {
            for form in forms where i + form.count < words.count {
                if form.enumerated().allSatisfy({ words[i + 1 + $0.offset].word == $0.element }) { end = words[i + form.count].end }
            }
        }
        if end == nil, bare, bareAllowed(name) {
            for form in forms where form.count <= words.count {
                if form.enumerated().allSatisfy({ words[$0.offset].word == $0.element }) { end = words[form.count - 1].end; break }
            }
        }
        guard let from = end else { return nil }
        let rest = String(text[from...])
        let trimmed = rest.drop { $0 == " " || $0 == "," || $0 == "." || $0 == "!" || $0 == "?" || $0 == ";" || $0 == ":" || $0 == "—" || $0 == "–" || $0 == "-" }
        return String(trimmed).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
