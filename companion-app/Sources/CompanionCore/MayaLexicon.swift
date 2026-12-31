import Foundation

/// Maya's pronouncer on the Mac: English text to the phonemes Kokoro reads, the same lookup as the Windows and Linux
/// Companion (companion-cross/src/maya-g2p.js, which follows misaki's en.py Lexicon without its part-of-speech tagger).
/// Words are looked up in misaki's US dictionaries; what is not there is worked out by stems (-s, -ed, -ing), parts
/// (camelCase, compounds, letters of an abbreviation) and, last, MayaRules. Pure code: tested against the JS output.
public final class MayaLexicon {
    /// A dictionary entry: one reading, or readings by part of speech (only DEFAULT and None are used, as in the JS).
    public enum Entry { case one(String), many([String: String]) }

    static let primary: Unicode.Scalar = "ˈ"
    static let secondary: Unicode.Scalar = "ˌ"
    static let vowels = Set("AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ".unicodeScalars)
    static let consonants = Set("bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ".unicodeScalars)
    static let usTaus = Set("AIOWYiuæɑəɛɪɹʊʌ".unicodeScalars)
    static let puncts = Set(";:,.!?—…\"“”".unicodeScalars)
    /// Every symbol Kokoro v1.0's tokenizer keeps (maya-g2p.js KOKORO_VOCAB).
    static let kokoroVocab = Set(";:,.!?—…\"()“” \u{0303}ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ".unicodeScalars)
    /// The most phonemes Kokoro takes at once (its context is 512 tokens, two of them the pads).
    public static let maxPhonemes = 510

    let golds: [String: Entry]
    let silvers: [String: Entry]

    public init(golds: [String: Entry], silvers: [String: Entry]) {
        self.golds = MayaLexicon.grow(golds)
        self.silvers = MayaLexicon.grow(silvers)
    }

    /// misaki's us_gold.json and us_silver.json as read from disk.
    public convenience init(goldJSON: Data, silverJSON: Data) throws {
        try self.init(golds: MayaLexicon.parse(goldJSON), silvers: MayaLexicon.parse(silverJSON))
    }

    static func parse(_ data: Data) throws -> [String: Entry] {
        guard let raw = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        var out: [String: Entry] = [:]
        for (k, v) in raw {
            if let s = v as? String { out[k] = .one(s) }
            else if let d = v as? [String: Any] { out[k] = .many(d.compactMapValues { $0 as? String }) }
        }
        return out
    }

    /// misaki's grow_dictionary: "hello" also answers "Hello", and "Paris" also "paris".
    static func grow(_ d: [String: Entry]) -> [String: Entry] {
        var e: [String: Entry] = [:]
        for (k, v) in d where k.count >= 2 {
            let cap = k.prefix(1).uppercased() + k.dropFirst().lowercased()
            if k == k.lowercased() { if k != cap { e[cap] = v } }
            else if k == cap { e[k.lowercased()] = v }
        }
        return e.merging(d) { _, new in new }
    }

    // MARK: stress

    /// misaki's apply_stress: none (nil), all removed (< -1), primary made secondary (-1 or 0), or added where missing.
    public static func applyStress(_ ps: String?, _ stress: Double?) -> String? {
        guard let ps, let stress else { return ps }
        let s = ps.unicodeScalars
        let hasP = s.contains(primary), hasS = s.contains(secondary)
        func restress(_ p: String) -> String {
            var ips = p.unicodeScalars.enumerated().map { (Double($0.offset), $0.element) }
            for i in ips.indices where ips[i].1 == primary || ips[i].1 == secondary {
                if let j = ips[i...].first(where: { vowels.contains($0.1) }) { ips[i] = (j.0 - 0.5, ips[i].1) }
            }
            // A stable sort, as JavaScript's.
            let sorted = ips.enumerated().sorted { ($0.element.0, $0.offset) < ($1.element.0, $1.offset) }
            var out = String.UnicodeScalarView()
            out.append(contentsOf: sorted.map { $0.element.1 })
            return String(out)
        }
        let noVowel = !s.contains(where: { vowels.contains($0) })
        let both = ps.replacingOccurrences(of: String(primary), with: "").replacingOccurrences(of: String(secondary), with: "")
        if stress < -1 { return both }
        if stress == -1 || ((stress == 0 || stress == -0.5) && hasP) {
            return ps.replacingOccurrences(of: String(secondary), with: "").replacingOccurrences(of: String(primary), with: String(secondary))
        }
        if (stress == 0 || stress == 0.5 || stress == 1) && !hasP && !hasS { return noVowel ? ps : restress(String(secondary) + ps) }
        if stress >= 1 && !hasP && hasS {
            guard let r = ps.range(of: String(secondary)) else { return ps }
            return ps.replacingCharacters(in: r, with: String(primary))
        }
        if stress > 1 && !hasP && !hasS { return noVowel ? ps : restress(String(primary) + ps) }
        return ps
    }

    // MARK: lookup

    /// What follows the word being read: a vowel (true), a consonant (false) or a pause (nil), as misaki's context.
    public struct Context { public var futureVowel: Bool? }

    static func isAlpha(_ w: String) -> Bool { !w.isEmpty && w.unicodeScalars.allSatisfy { ("A"..."Z").contains($0) || ("a"..."z").contains($0) } }
    func has(_ w: String) -> Bool { golds[w] != nil || silvers[w] != nil }
    func goldString(_ w: String) -> String? { if case .one(let s)? = golds[w] { return s }; return nil }

    /// Letters said one by one ("PDF"): each letter's name, the last one stressed.
    func letters(_ word: String) -> String? {
        let ps = word.filter { $0.isASCII && $0.isLetter }.map { goldString($0.uppercased()) }
        if ps.isEmpty || ps.contains(where: { $0 == nil }) { return nil }
        guard let joined = MayaLexicon.applyStress(ps.compactMap { $0 }.joined(), 0) else { return nil }
        guard let r = joined.range(of: String(MayaLexicon.secondary), options: .backwards) else { return joined }
        return joined.replacingCharacters(in: r, with: String(MayaLexicon.primary))
    }

    func known(_ word: String) -> Bool {
        if has(word) { return true }
        if !MayaLexicon.isAlpha(word.replacingOccurrences(of: "'", with: "")) { return false }
        if word.count == 1 { return true }
        if word == word.uppercased() && golds[word.lowercased()] != nil { return true }
        return word.dropFirst() == word.dropFirst().uppercased()
    }

    func lookup(_ input: String, _ stress: Double?, _ ctx: Context) -> String? {
        var word = input
        if word == word.uppercased() && golds[word] == nil { word = word.lowercased() }
        var ps: String?
        switch golds[word] ?? silvers[word] {
        case .one(let s)?: ps = s
        case .many(let d)?: ps = ctx.futureVowel == nil && d["None"] != nil ? d["None"] : d["DEFAULT"]
        case nil: ps = nil
        }
        guard let ps else { return letters(word) }
        return MayaLexicon.applyStress(ps, stress)
    }

    func special(_ word: String, _ ctx: Context) -> String? {
        switch word {
        case "a": return "ɐ"
        case "A": return "ˈA"
        case "an", "An": return "ɐn"
        case "I": return "ˌI"
        case "to", "To": return ctx.futureVowel == nil ? goldString("to") : ctx.futureVowel! ? "tʊ" : "tə"
        case "the", "The": return ctx.futureVowel == true ? "ði" : "ðə"
        case "in", "In": return ctx.futureVowel == nil ? "ˈɪn" : "ɪn"
        default: return nil
        }
    }

    static func last(_ s: String, _ back: Int = 1) -> Unicode.Scalar? {
        let u = Array(s.unicodeScalars)
        return u.count >= back ? u[u.count - back] : nil
    }

    func s(_ stem: String?) -> String? {
        guard let stem, let l = MayaLexicon.last(stem) else { return nil }
        if "ptkfθ".unicodeScalars.contains(l) { return stem + "s" }
        if "szʃʒʧʤ".unicodeScalars.contains(l) { return stem + "ᵻz" }
        return stem + "z"
    }
    func stemS(_ word: String, _ stress: Double?, _ ctx: Context) -> String? {
        guard word.count >= 3, word.hasSuffix("s") else { return nil }
        let stem: String
        if !word.hasSuffix("ss") && known(String(word.dropLast())) { stem = String(word.dropLast()) }
        else if (word.hasSuffix("'s") || (word.count > 4 && word.hasSuffix("es") && !word.hasSuffix("ies"))) && known(String(word.dropLast(2))) { stem = String(word.dropLast(2)) }
        else if word.count > 4 && word.hasSuffix("ies") && known(String(word.dropLast(3)) + "y") { stem = String(word.dropLast(3)) + "y" }
        else { return nil }
        return s(lookup(stem, stress, ctx))
    }
    func ed(_ stem: String?) -> String? {
        guard let stem, let l = MayaLexicon.last(stem) else { return nil }
        if "pkfθʃsʧ".unicodeScalars.contains(l) { return stem + "t" }
        if l == "d" { return stem + "ᵻd" }
        if l != "t" { return stem + "d" }
        if stem.unicodeScalars.count < 2 { return stem + "ɪd" }
        if let b = MayaLexicon.last(stem, 2), MayaLexicon.usTaus.contains(b) { return String(String.UnicodeScalarView(stem.unicodeScalars.dropLast())) + "ɾᵻd" }
        return stem + "ᵻd"
    }
    func stemEd(_ word: String, _ stress: Double?, _ ctx: Context) -> String? {
        guard word.count >= 4, word.hasSuffix("d") else { return nil }
        let stem: String
        if !word.hasSuffix("dd") && known(String(word.dropLast())) { stem = String(word.dropLast()) }
        else if word.count > 4 && word.hasSuffix("ed") && !word.hasSuffix("eed") && known(String(word.dropLast(2))) { stem = String(word.dropLast(2)) }
        else if word.count > 4 && word.hasSuffix("ied") && known(String(word.dropLast(3)) + "y") { stem = String(word.dropLast(3)) + "y" }
        else { return nil }
        return ed(lookup(stem, stress, ctx))
    }
    func ing(_ stem: String?) -> String? {
        guard let stem else { return nil }
        if stem.unicodeScalars.count > 1, MayaLexicon.last(stem) == "t", let b = MayaLexicon.last(stem, 2), MayaLexicon.usTaus.contains(b) {
            return String(String.UnicodeScalarView(stem.unicodeScalars.dropLast())) + "ɾɪŋ"
        }
        return stem + "ɪŋ"
    }
    func stemIng(_ word: String, _ stress: Double?, _ ctx: Context) -> String? {
        guard word.count >= 5, word.hasSuffix("ing") else { return nil }
        let base = String(word.dropLast(3))
        let stem: String
        if word.count > 5 && known(base) { stem = base }
        else if known(base + "e") { stem = base + "e" }
        else if word.count > 5, word.range(of: #"([bcdgklmnprstvxz])\1ing$|cking$"#, options: .regularExpression) != nil, known(String(word.dropLast(4))) { stem = String(word.dropLast(4)) }
        else { return nil }
        return ing(lookup(stem, stress, ctx))
    }

    /// misaki's get_word, without tags: the dictionary, then the word's stems; nil when none of them knows it.
    func word(_ input: String, _ stress: Double?, _ ctx: Context) -> String? {
        if let sp = special(input, ctx) { return sp }
        var word = input
        let wl = word.lowercased()
        let truthy = { (s: String?) in !(s ?? "").isEmpty }
        if word.count > 1 && MayaLexicon.isAlpha(word.replacingOccurrences(of: "'", with: "")) && word != wl && !has(word)
            && (word == word.uppercased() || word.dropFirst() == word.dropFirst().lowercased())
            && (has(wl) || truthy(stemS(wl, stress, ctx)) || truthy(stemEd(wl, stress, ctx)) || truthy(stemIng(wl, stress, ctx))) { word = wl }
        if has(word) { return lookup(word, stress, ctx) }
        if word.hasSuffix("s'") && golds[String(word.dropLast(2)) + "'s"] != nil { return lookup(String(word.dropLast(2)) + "'s", stress, ctx) }
        if word.hasSuffix("'") && known(String(word.dropLast())) { return lookup(String(word.dropLast()), stress, ctx) }
        return stemS(word, stress, ctx) ?? stemEd(word, stress, ctx) ?? stemIng(word, stress ?? 0.5, ctx)
    }

    /// A word the dictionary does not hold whole: its parts, its letters, or the spelling rules. Never nil.
    func unknown(_ word: String, _ stress: Double?, _ ctx: Context) -> String {
        // camelCase and PascalCase: "FriedLiver", "PowerShell", "iPhone".
        let parts = MayaText.all(word, #"[A-Z]?[a-z]+(?:'[a-z]+)?|[A-Z]+(?![a-z])|[A-Z]"#)
        if parts.count > 1 && parts.joined() == word.replacingOccurrences(of: "[^A-Za-z']", with: "", options: .regularExpression) {
            return parts.enumerated().map { say($0.element, stress: $0.offset > 0 ? -1 : stress, ctx) }.filter { !$0.isEmpty }.joined()
        }
        // An abbreviation: short and all capitals ("PDF", "API"), or no vowel letter at all ("npm").
        if (word == word.uppercased() && word.count <= 5) || word.range(of: "[aeiouyAEIOUY]", options: .regularExpression) == nil {
            if let l = letters(word) { return l }
        }
        // Two known words written as one ("loopback", "walkthrough").
        let w = Array(word.lowercased())
        var best: (score: Int, ps: String)?
        if w.count >= 6 {
            for i in 3...(w.count - 3) {
                let a = String(w[..<i]), b = String(w[i...])
                guard golds[a] != nil, known(b), let pb = self.word(b, nil, ctx) else { continue }
                let score = min(a.count, b.count)
                if best == nil || score > best!.score {
                    best = (score, [lookup(a, stress, ctx), MayaLexicon.applyStress(pb, -1)].compactMap { $0 }.filter { !$0.isEmpty }.joined())
                }
            }
        }
        if let best { return best.ps }
        let spelled = MayaLexicon.applyStress(MayaRules.spell(String(w)), stress.map { max($0, 0.5) }) ?? ""
        return !spelled.isEmpty ? spelled : (letters(word) ?? "")
    }

    /// One word as phonemes, its capitals setting its stress as misaki's cap_stresses do (0.5, or 2 for all capitals).
    func say(_ word: String, _ ctx: Context) -> String {
        let stress: Double? = word == word.lowercased() ? nil : word == word.uppercased() && word.count > 1 ? 2 : 0.5
        return say(word, stress: stress, ctx)
    }
    func say(_ word: String, stress: Double?, _ ctx: Context) -> String {
        self.word(word, stress, ctx) ?? unknown(word, stress, ctx)
    }

    // MARK: text

    static func nextVowel(_ ps: String, _ before: Bool?) -> Bool? {
        for c in ps.unicodeScalars {
            if vowels.contains(c) { return true }
            if consonants.contains(c) { return false }
            if puncts.contains(c) && !"\"“”".unicodeScalars.contains(c) { return nil }
        }
        return before
    }
    static func isPunct(_ s: String) -> Bool { s.range(of: #"^[;:,.!?—…"“”]+$"#, options: .regularExpression) != nil }

    /// Text to Kokoro's phonemes in one string: words separated by spaces, punctuation kept where it was.
    public func phonemize(_ text: String) -> String {
        let tokens = MayaText.all(MayaText.normalize(text), #"[A-Za-z][A-Za-z']*|[;:,.!?—…"“”]+|-+|\S"#)
        var out = [String](repeating: "", count: tokens.count)
        var ctx = Context(futureVowel: nil)
        for i in stride(from: tokens.count - 1, through: 0, by: -1) {
            let tk = tokens[i]
            var ps = ""
            if MayaLexicon.isPunct(tk) { ps = tk }
            else if tk.range(of: "^-+$", options: .regularExpression) != nil { ps = tk.count > 1 ? "—" : "" }
            else if tk.range(of: "^[A-Za-z]", options: .regularExpression) != nil {
                ps = say(tk.replacingOccurrences(of: "'+$", with: "", options: .regularExpression), ctx)
            }
            out[i] = ps
            ctx = Context(futureVowel: MayaLexicon.nextVowel(ps, ctx.futureVowel))
        }
        var s = ""
        for ps in out where !ps.isEmpty {
            let punct = MayaLexicon.isPunct(ps)
            if !s.isEmpty && !punct && !s.hasSuffix(" ") { s += " " }
            s += ps
            if punct && !(ps.hasSuffix("\"") || ps.hasSuffix("“")) { s += " " }
        }
        // Kokoro v1.0 reads misaki's flap as T, and a glottal stop as t.
        s = s.replacingOccurrences(of: "ɾ", with: "T").replacingOccurrences(of: "ʔ", with: "t")
        var kept = String.UnicodeScalarView()
        kept.append(contentsOf: s.unicodeScalars.filter { $0 == " " || MayaLexicon.kokoroVocab.contains($0) })
        return String(kept).replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
    }

    /// A piece Maya says: the sentence it comes from and its phonemes.
    public struct Piece: Equatable {
        public let text: String
        public let phonemes: String
        /// "Hi," before who speaks: a clear pause follows it (MayaPause).
        public let greeting: Bool

        init(text: String, phonemes: String, greeting: Bool = false) {
            self.text = text
            self.greeting = greeting
            // Match the FP16 clause ending in maya-g2p.js.
            if let last = phonemes.last, ",;:".contains(last) {
                self.phonemes = String(phonemes.dropLast()) + "."
            } else {
                self.phonemes = phonemes
            }
        }
    }

    /// The pieces of a reply, in order: sentences, a long one cut at a comma, then a space (maya-g2p.js chunks).
    public func chunks(_ text: String) -> [Piece] {
        var out: [Piece] = []
        let max = MayaLexicon.maxPhonemes
        for sentence in MayaText.shortFirst(MayaText.greeted(MayaText.sentences(text))) {
            let ps = phonemize(sentence)
            if ps.isEmpty { continue }
            if MayaText.greets(sentence) { out.append(Piece(text: sentence, phonemes: ps, greeting: true)); continue }
            var rest = Array(ps.unicodeScalars)
            if rest.count <= max { out.append(Piece(text: sentence, phonemes: ps)); continue }
            func str(_ a: ArraySlice<Unicode.Scalar>) -> String {
                var v = String.UnicodeScalarView(); v.append(contentsOf: a)
                return String(v).trimmingCharacters(in: .whitespaces)
            }
            func lastIndex(_ needle: String, _ from: Int) -> Int {
                let n = Array(needle.unicodeScalars)
                var i = Swift.min(from, rest.count - n.count)
                while i >= 0 { if Array(rest[i..<(i + n.count)]) == n { return i }; i -= 1 }
                return -1
            }
            while rest.count > max {
                var cut = lastIndex(", ", max)
                if cut < max / 3 { cut = lastIndex(" ", max) }
                if cut < 1 { cut = max }
                out.append(Piece(text: sentence, phonemes: str(rest[..<Swift.min(cut + 1, rest.count)])))
                rest = Array(str(rest[Swift.min(cut + 1, rest.count)...]).unicodeScalars)
            }
            if !rest.isEmpty { out.append(Piece(text: sentence, phonemes: str(rest[...]))) }
        }
        return out
    }
}
