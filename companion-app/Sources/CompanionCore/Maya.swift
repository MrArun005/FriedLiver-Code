import Foundation

/// Maya, the Companion's own voice, on the Mac: the same Kokoro-82M model, af_heart voice and pronouncer as the Windows
/// and Linux Companion (companion-cross/src/maya.js and maya-g2p.js), so she sounds the same on every computer. This
/// file is the text → phonemes → token ids part, pure code with no AppKit: tested against fixtures made by the JS.
/// The files are fetched on first use from pinned URLs and checked against their SHA-256, as WhisperModel's model is.
public enum MayaFiles {
    /// Hugging Face's onnx-community/Kokoro-82M-v1.0-ONNX at one commit (maya.js COMMIT): the bytes cannot change.
    public static let commit = "1939ad2a8e416c0acfeecc08a694d14ef25f2231"
    /// misaki's US dictionaries at the commit named in companion-cross/src/maya/NOTICE.txt (Apache-2.0).
    public static let misakiCommit = "fba1236595f2d2bf21d414ba6e57d25256afada3"

    public struct File: Equatable {
        public let name: String
        public let url: URL
        public let bytes: Int
        public let sha256: String
    }

    public static let model = File(name: "model_fp16.onnx",
        url: URL(string: "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/\(commit)/onnx/model_fp16.onnx")!,
        bytes: 163_234_740, sha256: "ba4527a874b42b21e35f468c10d326fdff3c7fc8cac1f85e9eb6c0dfc35c334a")
    public static let voice = File(name: "af_heart.bin",
        url: URL(string: "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/\(commit)/voices/af_heart.bin")!,
        bytes: 522_240, sha256: "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b")
    public static let gold = File(name: "us_gold.json",
        url: URL(string: "https://raw.githubusercontent.com/hexgrad/misaki/\(misakiCommit)/misaki/data/us_gold.json")!,
        bytes: 3_000_469, sha256: "dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f")
    public static let silver = File(name: "us_silver.json",
        url: URL(string: "https://raw.githubusercontent.com/hexgrad/misaki/\(misakiCommit)/misaki/data/us_silver.json")!,
        bytes: 3_099_517, sha256: "de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475")
    public static let all = [model, voice, gold, silver]
    /// A second voice, a man's, for the one who talks with her in a demo (maya-app Guest.swift): fetched only for that.
    public static let guest = File(name: "am_michael.bin",
        url: URL(string: "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/\(commit)/voices/am_michael.bin")!,
        bytes: 522_240, sha256: "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1")

    /// The model's sample rate and the width of one row of the voice file.
    public static let rate = 24_000
    public static let styleWidth = 256
}

/// Kokoro v1.0's tokenizer and the voice's style rows (maya.js ids, styleFor).
public enum MayaTokens {
    /// One id per phoneme symbol (maya.js VOCAB, from the model's tokenizer.json).
    public static let vocab: [Unicode.Scalar: Int64] = {
        let pairs: [(String, Int64)] = [
            (";", 1), (":", 2), (",", 3), (".", 4), ("!", 5), ("?", 6), ("—", 9), ("…", 10), ("\"", 11), ("(", 12), (")", 13),
            ("“", 14), ("”", 15), (" ", 16), ("\u{0303}", 17), ("ʣ", 18), ("ʥ", 19), ("ʦ", 20), ("ʨ", 21), ("ᵝ", 22), ("ꭧ", 23),
            ("A", 24), ("I", 25), ("O", 31), ("Q", 33), ("S", 35), ("T", 36), ("W", 39), ("Y", 41), ("ᵊ", 42), ("a", 43), ("b", 44),
            ("c", 45), ("d", 46), ("e", 47), ("f", 48), ("h", 50), ("i", 51), ("j", 52), ("k", 53), ("l", 54), ("m", 55), ("n", 56),
            ("o", 57), ("p", 58), ("q", 59), ("r", 60), ("s", 61), ("t", 62), ("u", 63), ("v", 64), ("w", 65), ("x", 66), ("y", 67),
            ("z", 68), ("ɑ", 69), ("ɐ", 70), ("ɒ", 71), ("æ", 72), ("β", 75), ("ɔ", 76), ("ɕ", 77), ("ç", 78), ("ɖ", 80), ("ð", 81),
            ("ʤ", 82), ("ə", 83), ("ɚ", 85), ("ɛ", 86), ("ɜ", 87), ("ɟ", 90), ("ɡ", 92), ("ɥ", 99), ("ɨ", 101), ("ɪ", 102), ("ʝ", 103),
            ("ɯ", 110), ("ɰ", 111), ("ŋ", 112), ("ɳ", 113), ("ɲ", 114), ("ɴ", 115), ("ø", 116), ("ɸ", 118), ("θ", 119), ("œ", 120),
            ("ɹ", 123), ("ɾ", 125), ("ɻ", 126), ("ʁ", 128), ("ɽ", 129), ("ʂ", 130), ("ʃ", 131), ("ʈ", 132), ("ʧ", 133), ("ʊ", 135),
            ("ʋ", 136), ("ʌ", 138), ("ɣ", 139), ("ɤ", 140), ("χ", 142), ("ʎ", 143), ("ʒ", 147), ("ʔ", 148), ("ˈ", 156), ("ˌ", 157),
            ("ː", 158), ("ʰ", 162), ("ʲ", 164), ("↓", 169), ("→", 171), ("↗", 172), ("↘", 173), ("ᵻ", 177),
        ]
        var d: [Unicode.Scalar: Int64] = [:]
        for (k, v) in pairs { d[k.unicodeScalars.first!] = v }
        return d
    }()

    /// Phonemes to the model's ids, padded [0, …, 0]; symbols it does not know are left out, as its tokenizer does.
    public static func ids(_ phonemes: String) -> [Int64] {
        [0] + phonemes.unicodeScalars.compactMap { vocab[$0] } + [0]
    }

    /// The voice's style for a piece of this many ids: one 256-wide row per length (kokoro-js does the same).
    public static func style(_ voice: [Float], count: Int) -> ArraySlice<Float> {
        let w = MayaFiles.styleWidth
        let row = min(max(count - 2, 0), voice.count / w - 1)
        return voice[(row * w)..<(row * w + w)]
    }
}

/// Text as Maya reads it (maya-g2p.js normalize, numbers and sentences).
public enum MayaText {
    static let ones = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
                       "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"]
    static let tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]
    static let scales: [(Int, String)] = [(1_000_000_000_000, "trillion"), (1_000_000_000, "billion"), (1_000_000, "million"), (1000, "thousand")]

    static func under1000(_ value: Int) -> String {
        var n = value
        var out: [String] = []
        if n >= 100 { out += [ones[n / 100], "hundred"]; n %= 100 }
        if n >= 20 { out.append(n % 10 != 0 ? "\(tens[n / 10])-\(ones[n % 10])" : tens[n / 10]) }
        else if n > 0 || out.isEmpty { out.append(ones[n]) }
        return out.joined(separator: " ")
    }

    /// 2450 → "two thousand four hundred fifty"; up to the trillions, larger read digit by digit.
    public static func cardinal(_ value: Int) -> String {
        if value < 0 || value >= 1_000_000_000_000_000 { return digits(String(value)) }
        if value == 0 { return "zero" }
        var n = value
        var out: [String] = []
        for (size, name) in scales where n >= size { out += [under1000(n / size), name]; n %= size }
        if n > 0 { out.append(under1000(n)) }
        return out.joined(separator: " ")
    }

    static let ordinalWords = ["one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth", "twelve": "twelfth"]
    public static func ordinal(_ n: Int) -> String {
        replace(cardinal(n), #"([a-z]+)$"#) { g in
            let w = g[0]!
            return ordinalWords[w] ?? (w.hasSuffix("y") ? "\(w.dropLast())ieth" : "\(w)th")
        }
    }

    /// 1984 → "nineteen eighty-four", 2026 → "twenty twenty-six", 2005 → "two thousand five", 1900 → "nineteen hundred".
    public static func year(_ n: Int) -> String {
        let hi = n / 100, lo = n % 100
        if n >= 2000 && n < 2010 { return cardinal(n) }
        if lo == 0 { return "\(cardinal(hi)) hundred" }
        return "\(cardinal(hi)) \(lo < 10 ? "oh \(ones[lo])" : cardinal(lo))"
    }

    static func digits(_ s: String) -> String {
        s.map { c in c.wholeNumberValue.map { ones[$0] } ?? String(c) }.joined(separator: " ")
    }

    /// "3.25" → "three point two five"; "2,450" → "two thousand four hundred fifty".
    static func numberWords(_ raw: String) -> String {
        let s = raw.replacingOccurrences(of: ",", with: "")
        if s.range(of: #"^[0-9]+\.[0-9]+$"#, options: .regularExpression) != nil {
            let parts = s.split(separator: ".", maxSplits: 1).map(String.init)
            return "\(cardinal(Int(parts[0]) ?? 0)) point \(digits(parts[1]))"
        }
        if s.range(of: #"^0[0-9]"#, options: .regularExpression) != nil || s.count > 15 { return digits(s) }
        return Int(s).map(cardinal) ?? digits(s)
    }

    /// A matched group of ASCII digits as a number.
    static func int(_ group: String?) -> Int { group.flatMap { Int($0) } ?? 0 }

    static func clock(_ h: Int, _ m: Int) -> String {
        if m == 0 { return "\(cardinal(h)) o'clock" }
        return "\(cardinal(h)) \(m < 10 ? "oh \(ones[m])" : cardinal(m))"
    }

    static let currency: [String: [String]] = ["$": ["dollar", "dollars", "cent", "cents"], "£": ["pound", "pounds", "penny", "pence"],
                                               "€": ["euro", "euros", "cent", "cents"], "₹": ["rupee", "rupees", "paisa", "paise"]]
    static let big = ["k": "thousand", "m": "million", "b": "billion"]

    /// Every match of pattern replaced by what f makes of its groups (g[0] the whole match, nil for a group not taken).
    static func replace(_ s: String, _ pattern: String, _ f: ([String?]) -> String) -> String {
        guard let re = try? NSRegularExpression(pattern: pattern) else { return s }
        let ns = s as NSString
        var out = ""
        var last = 0
        for m in re.matches(in: s, range: NSRange(location: 0, length: ns.length)) {
            out += ns.substring(with: NSRange(location: last, length: m.range.location - last))
            let groups = (0..<m.numberOfRanges).map { i -> String? in
                let r = m.range(at: i)
                return r.location == NSNotFound ? nil : ns.substring(with: r)
            }
            out += f(groups)
            last = m.range.location + m.range.length
        }
        return out + ns.substring(from: last)
    }
    static func sub(_ s: String, _ pattern: String, _ template: String) -> String {
        s.replacingOccurrences(of: pattern, with: template, options: .regularExpression)
    }

    /// Text as it should be read: markdown, links and symbols as words, numbers spelled out (maya-g2p.js normalize).
    /// Digits are written [0-9]: \d here also takes other scripts' digits, which Int does not read.
    public static func normalize(_ text: String) -> String {
        var t = text
        t = sub(t, #"```[\s\S]*?```"#, " ")
        t = sub(t, #"`([^`]*)`"#, "$1")
        t = sub(t, #"\[([^\]]+)\]\([^)]*\)"#, "$1")
        t = sub(t, #"https?://\S+"#, "a link")
        t = sub(t, #"\bwww\.\S+"#, "a link")
        t = sub(t, #"[*_#>|~]+"#, " ")
        t = sub(t, "[‘’]", "'")
        t = sub(t, "[“”]", "\"")
        t = t.replacingOccurrences(of: "–", with: "-")
        t = replace(t, #"([$£€₹])\s?([0-9][0-9,]*)(?:\.([0-9]{1,2}))?(?:\s?(thousand|million|billion|trillion|[kKmMbB])\b)?"#) { g in
            let names = currency[g[1]!]!
            let whole = g[2]!, cents = g[3], scale = g[4]
            let n = Int(whole.replacingOccurrences(of: ",", with: "")) ?? 0
            if let scale {
                return "\(numberWords(whole))\(cents.map { " point \(digits($0))" } ?? "") \(big[scale.lowercased()] ?? scale) \(names[1])"
            }
            let c = cents.map { Int($0.count == 1 ? "\($0)0" : $0) ?? 0 } ?? 0
            var parts: [String] = []
            if n != 0 || c == 0 { parts.append("\(cardinal(n)) \(n == 1 ? names[0] : names[1])") }
            if c != 0 { parts.append("\(cardinal(c)) \(c == 1 ? names[2] : names[3])") }
            return parts.joined(separator: " and ")
        }
        t = replace(t, #"([0-9][0-9,]*(?:\.[0-9]+)?)\s?%"#) { "\(numberWords($0[1]!)) percent" }
        t = replace(t, #"(?i)\b([0-9]{1,2}):([0-9]{2})(?::[0-9]{2})?\s?([ap])\.?m\.?(?![\w.])"#) { g in
            "\(clock(int(g[1]), int(g[2]))) \((g[3] ?? "").uppercased()) M"
        }
        t = replace(t, #"\b([0-9]{1,2}):([0-9]{2})\b"#) { clock(int($0[1]), int($0[2])) }
        t = replace(t, #"(?i)\b([0-9]+)(st|nd|rd|th)\b"#) { g in Int(g[1]!).map(ordinal) ?? g[0]! }
        t = sub(t, #"([0-9])\s?-\s?(?=[0-9])"#, "$1 to ")
        t = replace(t, #"(?<![0-9.])\b(1[1-9][0-9][0-9]|20[0-9][0-9])\b(?![0-9,.][0-9])(?!s\b)"#) { year(int($0[1])) }
        t = replace(t, #"\b(1[1-9][0-9]0|20[0-9]0)s\b"#) { g in
            replace(year(int(g[1])), #"(\w+)$"#) { w in w[0]!.hasSuffix("y") ? "\(w[0]!.dropLast())ies" : "\(w[0]!)s" }
        }
        t = replace(t, #"[0-9][0-9,]*(?:\.[0-9]+)?"#) { g in
            let m = g[0]!
            if m.range(of: #"^[0-9]{1,3}(,[0-9]{3})+(\.[0-9]+)?$|^[0-9]+(\.[0-9]+)?$"#, options: .regularExpression) != nil { return " \(numberWords(m)) " }
            return " \(m.split(separator: ",", omittingEmptySubsequences: false).map { numberWords(String($0)) }.joined(separator: ", ")) "
        }
        t = sub(t, #"\s&\s"#, " and ")
        t = sub(t, #"\s\+\s"#, " plus ")
        t = sub(t, #"\s=\s"#, " equals ")
        t = t.replacingOccurrences(of: "@", with: " at ")
        t = sub(t, #"(\p{L})/(?=\p{L})"#, "$1 or ")
        t = sub(t, #"[\\/]+"#, " ")
        t = sub(t, #"[\[\]{}<>^]"#, " ")
        t = t.replacingOccurrences(of: "(", with: ", ").replacingOccurrences(of: ")", with: ", ")
        t = sub(t, #"\s*\n\s*\n\s*"#, ". ")
        t = sub(t, #"\s+"#, " ")
        t = sub(t, #"\s+([,.!?;:])"#, "$1")
        t = sub(t, #"([,;:])(?:\s*[,;:])+"#, "$1")
        return t.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// A sentence longer than this many characters is said in clauses; a clause shorter than shortClause is not alone.
    static let longSentence = 90
    static let shortClause = 30

    static func all(_ s: String, _ pattern: String) -> [String] {
        guard let re = try? NSRegularExpression(pattern: pattern) else { return [] }
        let ns = s as NSString
        return re.matches(in: s, range: NSRange(location: 0, length: ns.length)).map { ns.substring(with: $0.range) }
    }

    /// Text in the pieces Maya says one after another: whole sentences, a long one clause by clause, so the first can
    /// play while the next is made (maya-g2p.js sentences).
    public static func sentences(_ text: String) -> [String] {
        let parts = all(normalize(text), #"[^.!?…]+(?:[.!?…]+["”]?|$)"#)
        var out: [String] = []
        for p in parts.map({ $0.trimmingCharacters(in: .whitespacesAndNewlines) })
        where p.range(of: "[A-Za-z0-9]", options: .regularExpression) != nil {
            if p.utf16.count <= longSentence {
                // Match the first-breath rule in maya-g2p.js.
                if out.isEmpty, let cut = p.firstIndex(where: { ",;:".contains($0) }),
                   p[...cut].utf16.count >= 20, p[p.index(after: cut)...].first == " " {
                    let tail = p[p.index(after: cut)...].drop(while: { $0 == " " })
                    if tail.utf16.count >= 20 {
                        out.append(String(p[...cut]))
                        out.append(String(tail))
                        continue
                    }
                }
                out.append(p)
                continue
            }
            var held = ""
            let first = out.count
            let clauses = all(p, #"[^,;:]+(?:[,;:]+|$)"#)
            for clause in (clauses.isEmpty ? [p] : clauses) {
                let c = clause.trimmingCharacters(in: .whitespacesAndNewlines)
                held = held.isEmpty ? c : "\(held) \(c)"
                if held.utf16.count >= shortClause { out.append(held); held = "" }
            }
            if !held.isEmpty {
                if out.count > first { out[out.count - 1] += " \(held)" } else { out.append(held) }
            }
        }
        return out
    }

    static func greets(_ s: String) -> Bool { s.range(of: "^(?:Hi|Hello|Hey),$", options: [.regularExpression, .caseInsensitive]) != nil }

    /// "Hi, I'm Maya.": the greeting is a piece of its own, with a clear pause after it (maya-g2p.js GREETING). Not "Hi, please open…".
    static func greeted(_ sentences: [String]) -> [String] {
        sentences.flatMap { s -> [String] in
            guard let r = s.range(of: "^(?:Hi|Hello|Hey),?\\s+(?=(?:I'm|I\u{2019}m|I am|my name)\\b)", options: [.regularExpression, .caseInsensitive]) else { return [s] }
            let word = s[r].trimmingCharacters(in: CharacterSet(charactersIn: ", ").union(.whitespaces))
            return ["\(word),", String(s[r.upperBound...])]
        }
    }

    /// The first piece of an answer is short, so that she begins soon: nothing is heard before it is whole (maya-g2p.js
    /// shortFirst). Cut where a voice may break off without a comma: before a joining word.
    static func shortFirst(_ pieces: [String]) -> [String] {
        guard let at = pieces.firstIndex(where: { !greets($0) }), pieces[at].utf16.count > 42 else { return pieces }
        let first = pieces[at] as NSString
        let joins = try! NSRegularExpression(pattern: " (?=(?:and|but|or|so|because|which|that|while|when|with|from|into|is|are|was|were|has|have|in|on|at|for|to) )")
        guard let cut = joins.matches(in: first as String, range: NSRange(location: 0, length: first.length)).map(\.range.location)
            .first(where: { $0 >= 18 && first.length - $0 > 12 }), cut <= 42 else { return pieces }
        return pieces[..<at] + [first.substring(to: cut), first.substring(from: cut + 1)] + pieces[(at + 1)...]
    }
}

/// The pause between "Hi," and "I'm Maya", which play one right after the other: the silence left at the end of the one
/// and the start of the other (maya.js trimmed, GREETING_MS).
public enum MayaPause {
    public static let ms = 350
    static let silent: Float = 0.004

    /// The sound of a piece with what is left of its own quiet: 100 ms after a greeting, the rest before the piece after it.
    public static func trimmed(_ samples: [Float], greeting: Bool, afterGreeting: Bool) -> [Float] {
        guard greeting || afterGreeting, let first = samples.firstIndex(where: { abs($0) >= silent }), let last = samples.lastIndex(where: { abs($0) >= silent }) else { return samples }
        let perMs = MayaFiles.rate / 1000
        let from = afterGreeting ? max(0, first - (ms - 100) * perMs) : 0
        let to = greeting ? min(samples.count, last + 1 + 100 * perMs) : samples.count
        return Array(samples[from..<to])
    }
}
