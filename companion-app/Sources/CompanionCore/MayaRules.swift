import Foundation

/// Maya's last resort for a word no dictionary holds: the same English spelling rules as the Windows and Linux
/// Companion (companion-cross/src/maya-rules.js), rule for rule and in the same order, so a new word sounds the same
/// on every computer. Pure code, no AppKit: tested.
public enum MayaRules {
    /// Rules by first letter, each (left, letters, right, phonemes), longest letters first as maya-rules.js sorts them.
    /// Context classes: ' ' the edge of the word, '#' vowels, ':' any consonants, '^' one consonant, '+' e/i/y,
    /// '%' a suffix, '.' a voiced consonant, '@' a "long u" consonant.
    static let table: [Character: [(String, String, String, String)]] = [
        "a": [
            ("", "again", "", "əɡɛn"), ("#:", "ally", "", "əli"), (" :", "able", "", "Abəl"), ("", "able", "", "əbəl"),
            ("", "are", " ", "ɑɹ"), ("", "any", "", "ɛni"), (" ", "arr", "", "əɹ"), ("", "arr", "", "æɹ"),
            ("", "air", "", "ɛɹ"), ("#:", "als", " ", "əlz"), ("", "alk", "", "ɔk"), ("", "ang", "+", "Anʤ"),
            ("", "ar", "o", "əɹ"), ("", "ar", "#", "ɛɹ"), ("^", "as", "#", "As"), ("", "aw", "", "ɔ"),
            (" ", "al", "#", "əl"), ("#:", "ag", "e", "ɪʤ"), (" :", "ar", " ", "ɑɹ"), ("", "ar", " ", "əɹ"),
            ("", "ar", "", "ɑɹ"), ("", "ai", "", "A"), ("", "ay", "", "A"), ("", "au", "", "ɔ"),
            ("#:", "al", " ", "əl"), ("", "al", "^", "ɔl"), (" ", "a", " ", "ə"), ("", "a", "wa", "ə"),
            ("", "a", "^+#", "A"), ("", "a", "^+:#", "æ"), (" :", "a", "^+ ", "A"), ("", "a", "^%", "A"),
            ("", "a", "", "æ"),
        ],
        "b": [
            ("", "being", "", "biɪŋ"), (" ", "both", " ", "bOθ"), ("", "buil", "", "bɪl"), (" ", "bus", "#", "bɪz"),
            (" ", "be", "^#", "bɪ"), ("", "bb", "", "b"), ("", "b", "", "b"),
        ],
        "c": [
            ("", "com", "%", "kʌm"), (" ", "ch", "^", "k"), ("^e", "ch", "", "k"), ("", "ch", "", "ʧ"),
            (" s", "ci", "#", "sI"), ("", "ci", "a", "ʃ"), ("", "ci", "o", "ʃ"), ("", "ci", "en", "ʃ"),
            ("", "ck", "", "k"), ("", "cc", "+", "ks"), ("", "cc", "", "k"), ("", "c", "+", "s"),
            ("", "c", "", "k"),
        ],
        "d": [
            (" ", "doing", "", "duɪŋ"), (" ", "does", "", "dʌz"), ("#:", "ded", " ", "dᵻd"), (" ", "dow", "", "dW"),
            (" ", "de", "^#", "dɪ"), (" ", "do", " ", "du"), ("", "du", "a", "ʤu"), ("", "dd", "", "d"),
            (".e", "d", " ", "d"), ("#:^e", "d", " ", "t"), ("", "d", "", "d"),
        ],
        "e": [
            ("#:", "ement", "", "mənt"), (" ", "even", "", "ivən"), ("", "eful", "", "fʊl"), ("", "earn", "", "ɜɹn"),
            ("", "eigh", "", "A"), ("", "eri", "#", "iɹi"), ("", "eri", "", "ɛɹɪ"), ("#:", "ely", " ", "li"),
            (" ", "ear", "^", "ɜɹ"), ("", "ead", "", "ɛd"), (" ", "eye", "", "I"), ("#", "ed", " ", "d"),
            ("", "ev", "er", "ɛv"), ("#:", "er", "#", "əɹ"), ("", "er", "#", "ɛɹ"), ("", "er", "", "ɜɹ"),
            ("@", "ew", "", "u"), ("", "ew", "", "ju"), ("#:s", "es", " ", "ᵻz"), ("#:c", "es", " ", "ᵻz"),
            ("#:g", "es", " ", "ᵻz"), ("#:z", "es", " ", "ᵻz"), ("#:x", "es", " ", "ᵻz"), ("", "ee", "", "i"),
            ("#:", "ea", " ", "iə"), ("", "ea", "su", "ɛ"), ("", "ea", "", "i"), ("", "ei", "", "i"),
            ("", "ey", "", "i"), ("", "eu", "", "ju"), ("#:", "e", " ", ""), ("':^", "e", " ", ""),
            (" :", "e", " ", "i"), ("#:", "e", "d ", ""), ("", "e", "^%", "i"), ("#:", "e", "w", ""),
            ("", "e", "o", "i"), ("#:", "e", "s ", ""), ("", "e", "", "ɛ"),
        ],
        "f": [
            ("", "ful", "", "fʊl"), ("", "ff", "", "f"), ("", "f", "", "f"),
        ],
        "g": [
            ("", "great", "", "ɡɹAt"), ("su", "gges", "", "ɡʤɛs"), ("", "giv", "", "ɡɪv"), ("", "ge", "t", "ɡɛ"),
            ("", "gg", "", "ɡ"), ("#", "gh", "", ""), ("", "gh", "", "ɡ"), (" ", "g", "i^", "ɡ"),
            (" b#", "g", "", "ɡ"), ("", "g", "+", "ʤ"), ("", "g", "", "ɡ"),
        ],
        "h": [
            (" ", "here", "", "hiɹ"), (" ", "hour", "", "Wəɹ"), (" ", "hav", "", "hæv"), ("", "how", "", "hW"),
            ("", "h", "#", "h"), ("", "h", "", ""),
        ],
        "i": [
            ("", "ique", "", "ik"), ("", "ier", "", "iəɹ"), ("#:r", "ied", "", "id"), ("", "ied", " ", "Id"),
            ("", "ien", "", "iɛn"), ("", "igh", "", "I"), ("", "ild", "", "Ild"), ("", "ign", " ", "In"),
            ("", "ign", "^", "In"), ("", "ign", "%", "In"), (" ", "in", "", "ɪn"), ("", "in", "d", "In"),
            ("", "ie", "t", "Iɛ"), ("", "ie", "", "i"), ("", "ir", "#", "Iɹ"), ("", "iz", "%", "Iz"),
            ("", "is", "%", "Iz"), ("", "ir", "", "ɜɹ"), ("", "ia", "", "iə"), ("", "io", "", "iO"),
            (" ", "i", " ", "I"), (" :", "i", "%", "I"), ("", "i", "%", "i"), ("", "i", "^+:#", "ɪ"),
            ("", "i", "d%", "I"), ("+^", "i", "^+", "ɪ"), ("", "i", "t%", "I"), ("#:^", "i", "^+", "ɪ"),
            ("", "i", "^+", "I"), ("", "i", "", "ɪ"),
        ],
        "j": [
            ("", "j", "", "ʤ"),
        ],
        "k": [
            (" ", "k", "n", ""), ("", "k", "", "k"),
        ],
        "l": [
            ("", "lead", "", "lid"), ("", "lo", "c#", "lO"), ("l", "l", "", ""), ("#:^", "l", "%", "əl"),
            ("", "l", "", "l"),
        ],
        "m": [
            ("", "mov", "", "muv"), ("", "mm", "", "m"), ("", "m", "", "m"),
        ],
        "n": [
            ("", "ngl", "%", "ŋɡəl"), (" ", "now", " ", "nW"), ("e", "ng", "+", "nʤ"), ("", "ng", "r", "ŋɡ"),
            ("", "ng", "#", "ŋɡ"), ("", "ng", "", "ŋ"), ("", "nk", "", "ŋk"), ("", "nn", "", "n"),
            ("", "n", "", "n"),
        ],
        "o": [
            ("", "orough", "", "ɜɹO"), ("", "ought", "", "ɔt"), ("", "other", "", "ʌðəɹ"), (" ", "over", "", "Ovəɹ"),
            ("", "ough", "", "ʌf"), ("", "ould", "", "ʊd"), ("", "oing", "", "Oɪŋ"), (" ", "only", "", "Onli"),
            (" ", "once", "", "wʌns"), ("", "on't", "", "Ont"), ("#:", "ors", " ", "əɹz"), (" ", "one", "", "wʌn"),
            ("", "ous", "", "əs"), ("", "our", "", "ɔɹ"), ("", "oup", "", "up"), ("", "oor", "", "ɔɹ"),
            ("", "ook", "", "ʊk"), ("", "ood", "", "ʊd"), ("", "oss", " ", "ɔs"), ("", "of", " ", "əv"),
            ("#:", "or", " ", "əɹ"), ("", "or", "", "ɔɹ"), ("", "ow", "", "O"), ("", "ov", "", "ʌv"),
            ("", "ol", "d", "Ol"), (" ", "ou", "", "W"), ("h", "ou", "s#", "W"), ("^", "ou", "^l", "ʌ"),
            ("", "ou", "", "W"), ("", "oy", "", "Y"), ("", "oi", "", "Y"), ("", "oo", "", "u"),
            ("", "oa", "", "O"), ("i", "on", "", "ən"), ("#:", "on", " ", "ən"), ("#^", "on", "", "ən"),
            ("", "of", "^", "ɔf"), ("#:^", "om", "", "ʌm"), ("", "o", "^%", "O"), ("", "o", "^en", "O"),
            ("", "o", "^i#", "O"), ("", "o", "e", "O"), ("", "o", " ", "O"), ("c", "o", "n", "ɑ"),
            ("", "o", "ng", "ɔ"), (" :^", "o", "n", "ʌ"), ("", "o", "st ", "O"), ("", "o", "", "ɑ"),
        ],
        "p": [
            ("", "peop", "", "pip"), ("", "pow", "", "pW"), ("", "put", " ", "pʊt"), ("", "ph", "", "f"),
            ("", "pp", "", "p"), ("", "p", "", "p"),
        ],
        "q": [
            ("", "quar", "", "kwɔɹ"), ("", "qu", "", "kw"), ("", "q", "", "k"),
        ],
        "r": [
            (" ", "re", "^#", "ɹi"), ("", "rr", "", "ɹ"), ("", "r", "", "ɹ"),
        ],
        "s": [
            ("#", "sion", "", "ʒən"), ("", "some", "", "sʌm"), ("", "said", "", "sɛd"), ("^", "sion", "", "ʃən"),
            ("#", "sur", "#", "ʒəɹ"), ("", "sur", "#", "ʃəɹ"), ("#", "ssu", "#", "ʃu"), ("#", "sed", " ", "zd"),
            (" ", "sch", "", "sk"), ("", "sh", "", "ʃ"), ("#", "su", "#", "ʒu"), ("#", "sm", "", "zm"),
            ("#", "sn", "'", "zᵊn"), ("#", "s", "#", "z"), ("", "s", "s", ""), (".", "s", " ", "z"),
            ("#:.e", "s", " ", "z"), ("#:^##", "s", " ", "z"), ("#:^#", "s", " ", "s"), ("u", "s", " ", "s"),
            (" :#", "s", " ", "z"), ("", "s", "c+", ""), ("", "s", "", "s"),
        ],
        "t": [
            ("", "through", "", "θɹu"), ("", "though", " ", "ðO"), (" ", "there", "", "ðɛɹ"), ("", "their", "", "ðɛɹ"),
            ("", "these", " ", "ðiz"), ("", "those", "", "ðOz"), ("", "that", " ", "ðæt"), (" ", "this", " ", "ðɪs"),
            (" ", "they", "", "ðA"), ("", "ther", "", "ðəɹ"), (" ", "than", " ", "ðæn"), (" ", "them", " ", "ðɛm"),
            (" ", "then", "", "ðɛn"), (" ", "thus", "", "ðʌs"), ("", "tien", "", "ʃən"), (" ", "the", " ", "ðə"),
            ("#:", "ted", " ", "ᵻd"), ("", "tur", "#", "ʧəɹ"), (" ", "two", "", "tu"), ("", "to", " ", "tu"),
            ("", "th", "", "θ"), ("s", "ti", "#n", "ʧ"), ("", "ti", "o", "ʃ"), ("", "ti", "a", "ʃ"),
            ("", "tu", "a", "ʧu"), ("", "tt", "", "t"), ("", "t", "", "t"),
        ],
        "u": [
            (" ", "upon", "", "əpɔn"), (" ", "un", "i", "jun"), (" ", "un", "", "ʌn"), ("@", "ur", "#", "ʊɹ"),
            ("", "ur", "#", "jʊɹ"), ("", "ur", "", "ɜɹ"), ("", "uy", "", "I"), ("", "u", "^ ", "ʌ"),
            ("", "u", "^^", "ʌ"), (" g", "u", "#", ""), ("g", "u", "%", ""), ("g", "u", "#", "w"),
            ("#n", "u", "", "ju"), ("@", "u", "", "u"), ("", "u", "", "ju"),
        ],
        "v": [
            ("", "view", "", "vju"), ("", "v", "", "v"),
        ],
        "w": [
            ("", "where", "", "wɛɹ"), (" ", "were", "", "wɜɹ"), ("", "what", "", "wʌt"), ("", "whol", "", "hOl"),
            ("", "who", "", "hu"), ("", "war", "", "wɔɹ"), ("", "wor", "^", "wɜɹ"), ("", "wa", "s", "wɑ"),
            ("", "wa", "t", "wɑ"), ("", "wh", "", "w"), ("", "wr", "", "ɹ"), ("", "w", "", "w"),
        ],
        "x": [
            (" ", "x", "", "z"), ("", "x", "", "ks"),
        ],
        "y": [
            ("", "young", "", "jʌŋ"), (" ", "you", "", "ju"), (" ", "yes", "", "jɛs"), (" ", "y", "", "j"),
            ("#:^", "y", " ", "i"), ("#:^", "y", "i", "i"), (" :", "y", " ", "I"), (" :", "y", "#", "I"),
            (" :", "y", "^+:#", "ɪ"), (" :", "y", "^#", "I"), ("", "y", "", "ɪ"),
        ],
        "z": [
            ("", "zz", "", "z"), ("", "z", "", "z"),
        ],
    ]

    private static let vowelLetters: Set<Character> = Set("aeiouy")
    private static func isV(_ c: Character?) -> Bool { c.map { vowelLetters.contains($0) } ?? false }
    private static func isC(_ c: Character?) -> Bool { c.map { $0 >= "a" && $0 <= "z" && !vowelLetters.contains($0) } ?? false }
    private static let suffixes: Set<String> = ["ely", "ing", "es", "ed", "er", "e", "s"]

    private static func one(_ p: Character, _ c: Character?) -> Bool? {
        switch p {
        case "^": return isC(c)
        case "+": return c.map { "eiy".contains($0) } ?? false
        case ".": return c.map { "bdvgjlmnrwz".contains($0) } ?? false
        case "@": return c.map { "tsrdlzjn".contains($0) } ?? false
        default: return nil
        }
    }

    /// Whether the letters on one side of `at` match a context pattern: step +1 reads right from at, -1 reads left
    /// from at - 1 with the pattern read from its end (maya-rules.js matches).
    static func matches(_ word: [Character], _ at: Int, _ pat: String, _ step: Int) -> Bool {
        var j = step > 0 ? at : at - 1
        let letter = { (i: Int) -> Character? in i >= 0 && i < word.count ? word[i] : nil }
        for p in (step > 0 ? Array(pat) : Array(pat.reversed())) {
            switch p {
            case " ":
                if j >= 0 && j < word.count { return false }
            case "#":
                if !isV(letter(j)) { return false }
                while isV(letter(j)) { j += step }
            case ":":
                while isC(letter(j)) { j += step }
            case "%":
                if step < 0 || !suffixes.contains(String(word[min(max(j, 0), word.count)...])) { return false }
                j = word.count
            default:
                if let ok = one(p, letter(j)) {
                    if !ok { return false }
                } else if letter(j) != p {
                    return false
                }
                j += step
            }
        }
        return true
    }

    /// A word's letters as phonemes, before the stress is placed.
    static func sounds(_ word: String) -> String {
        let w = Array(word)
        var out = ""
        var i = 0
        while i < w.count {
            guard let list = table[w[i]] else { i += 1; continue }
            var hit: (String, String, String, String)?
            for r in list {
                let letters = Array(r.1)
                if i + letters.count <= w.count, Array(w[i..<(i + letters.count)]) == letters,
                   matches(w, i, r.0, -1), matches(w, i + letters.count, r.2, 1) { hit = r; break }
            }
            guard let h = hit else { i += 1; continue }
            out += h.3
            i += h.1.count
        }
        return out
    }

    private static let phoneVowels: Set<Unicode.Scalar> = Set("AIOWYiuæɑɔəɛɜɪʊʌᵻ".unicodeScalars)
    private static let reduced: Set<Unicode.Scalar> = Set("æʌɑ".unicodeScalars)

    /// The stress on one vowel: the first, the second after an unstressed prefix, or before -tion/-ic endings.
    static func stress(_ word: String, _ ps: String) -> String {
        let chars = Array(ps.unicodeScalars)
        let vowels = chars.indices.filter { phoneVowels.contains(chars[$0]) && chars[$0] != "ə" && chars[$0] != "ᵻ" }
        if vowels.isEmpty { return ps }
        var k = 0
        if vowels.count > 1, word.range(of: #"^(a|be|de|re|con|com|ex|pro|per|pre|for|mis|un)(?=[a-z]{3})"#, options: .regularExpression) != nil { k = 1 }
        if vowels.count > 1, word.range(of: #"(tion|sion|ic|ical|ity|ian)$"#, options: .regularExpression) != nil {
            k = vowels.count - (word.range(of: #"(ity|ical)$"#, options: .regularExpression) != nil ? 3 : 2)
        }
        k = max(0, min(vowels.count - 1, k))
        let at = vowels[k]
        // English weakens the short vowels it does not stress ("about", "lemon"): those become a schwa.
        var out = String.UnicodeScalarView()
        for (i, c) in chars.enumerated() {
            if i == at { out.append("ˈ") }
            out.append(i != at && reduced.contains(c) ? "ə" : c)
        }
        return String(out)
    }

    /// A word to misaki's phonemes, by the rules; "" for nothing to say.
    public static func spell(_ word: String) -> String {
        let w = word.lowercased().replacingOccurrences(of: "[^a-z']", with: "", options: .regularExpression)
        if w.isEmpty { return "" }
        return stress(w, sounds(w))
    }
}
