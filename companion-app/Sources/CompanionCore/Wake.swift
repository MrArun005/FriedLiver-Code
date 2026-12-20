import Foundation

/// The wake word: "Hey Maya", or her name alone as the first thing said ("Maya, open Notes"; "Maya, Maya" too), starts
/// listening as the voice shortcut does. She is the only name the Companion answers to (FirstRun.maya); the helper's
/// look is never a name. The editor's named agents ("Hey Pilot", docs/WORKFORCE.md) wake it too. Off until turned on
/// under Wake Word. Heard on this Mac only. The same rules as companion-cross/src/wake.js on Windows.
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

    /// What the person says: "Hey Maya", or just "Maya" (her name alone wakes her too).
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

    /// With bare (the name alone wakes it), the name as the first words heard counts too ("Maya, open Notes"), never
    /// a name in the middle of a sentence ("I told Maya"). The name said again at once ("Maya, Maya, open Notes", "Hey
    /// Maya, hey Maya"), with or without a greeting, wakes it once: the request is what follows the last of them, ""
    /// for the name alone. The same as companion-cross/src/wake.js matchWake.
    public static func match(_ text: String, name: String?, bare: Bool = false) -> String? {
        let words = tokens(text)
        let forms = nameForms(name).map { tokens($0).map { $0.word } }.filter { !$0.isEmpty }
        /// The name's words from word `at`, or 0 when they are not there.
        func nameAt(_ at: Int) -> Int {
            for form in forms where at >= 0 && at + form.count <= words.count {
                if form.enumerated().allSatisfy({ words[at + $0.offset].word == $0.element }) { return form.count }
            }
            return 0
        }
        var next: Int?
        for i in words.indices where greetings.contains(words[i].word) {
            let n = nameAt(i + 1)
            if n > 0 { next = i + 1 + n }
        }
        if next == nil, bare, bareAllowed(name) {
            let n = nameAt(0)
            if n > 0 { next = n }
        }
        guard var after = next else { return nil }
        // The name again, at once (a greeting before it or not): taken with the first.
        while true {
            let greeted = after < words.count && greetings.contains(words[after].word) ? 1 : 0
            let n = nameAt(after + greeted)
            if n == 0 { break }
            after += greeted + n
        }
        let from = words[after - 1].end
        let rest = String(text[from...])
        let trimmed = rest.drop { $0 == " " || $0 == "," || $0 == "." || $0 == "!" || $0 == "?" || $0 == ";" || $0 == ":" || $0 == "—" || $0 == "–" || $0 == "-" }
        return String(trimmed).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
