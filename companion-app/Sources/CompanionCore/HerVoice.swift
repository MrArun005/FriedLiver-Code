import Foundation

/// A phrase the small recognizer heard in a stretch of sound (KeywordSpotter): what it means, and where it begins and ends.
public struct SpottedPhrase: Equatable {
    /// `none`: "don't stop" and the like, which are not what is in them.
    public enum Means: String { case stop, wait, go, none }
    public let means: Means
    public let phrase: String
    public let firstMs: Int
    public let lastMs: Int
    public init(means: Means, phrase: String, firstMs: Int, lastMs: Int) {
        self.means = means
        self.phrase = phrase
        self.firstMs = firstMs
        self.lastMs = lastMs
    }
}

/// What hears the phrases: one stretch of speech at a time (open, push, close), 16 kHz samples from -1 to 1; `hear` for sound at hand.
public protocol PhraseSpotter: AnyObject {
    func open()
    func push(_ samples: [Float]) -> [SpottedPhrase]
    func close()
    func hear(_ samples: [Float]) -> [SpottedPhrase]
}

/// What Maya is saying and when, piece by piece, to tell whether a word heard was hers: as companion-cross/src/ears.js
/// HerVoice. Times are in ms on one clock.
public struct HerVoice {
    /// Her sound reaches the microphone this much later at most.
    static let lagMs = 700.0
    /// From here on the sound follows hers so closely that it is hers.
    static let hersFrom = 0.8
    /// This much louder than her voice comes back, and it is somebody else (6 dB).
    static let louderBy = 2.0
    static let near: [SpottedPhrase.Means: String] = [.stop: "stop|top\\b|cancel|abort|mind", .wait: "w(?:ai|eigh)t|hold|hang|on\\b|pau|second|moment|minute|don't", .go: "go on|carry on|continue|keep going|resume"]

    struct Piece {
        var text: String
        /// How loud each 20 ms is; empty for the system's voice, whose sound is not known.
        var env: [Double]
        var at: Double
        var end: Double
        /// The phrases in her own sound, where they begin.
        var phrases: [(means: SpottedPhrase.Means, at: Double)]
    }

    private(set) var pieces: [Piece] = []
    private var until = -Double.infinity
    private(set) var heldAt: Double?
    public private(set) var answer = 0
    private var ratios: [Double] = []
    private var window: (from: Double, sum: Double, n: Int)?

    public init() {}

    static func envelope(_ samples: [Float], rate: Int = 16_000) -> [Double] {
        let hop = rate / 50
        guard hop > 0 else { return [] } // the system's voice: no sound known, and no rate
        return stride(from: 0, to: samples.count - hop + 1, by: hop).map { at in
            var sum = 0.0
            for i in at..<(at + hop) { sum += Double(samples[i]) * Double(samples[i]) }
            return (sum / Double(hop)).squareRoot()
        }
    }

    /// Whether a piece needs `phrases`: her words hold one of those the small recognizer listens for.
    public static func holdsOne(_ text: String) -> Bool { near.values.contains { ControlWords.words(text).joined(separator: " ").range(of: $0, options: .regularExpression) != nil } }

    /// A new answer begins: what was said before is over.
    public mutating func next(now: Double) {
        cut(now: now)
        answer += 1
    }

    /// `samples` at `rate`, empty for the system's voice; `phrases`: the small recognizer's, over these samples.
    public mutating func said(_ text: String, samples: [Float], rate: Int, phrases: [SpottedPhrase] = [], now: Double) {
        let at = max(now, until)
        let ms = samples.isEmpty ? 400 * Double(max(1, ControlWords.words(text).count)) : Double(samples.count) * 1000 / Double(rate)
        pieces.removeAll { $0.end <= now - 5000 }
        pieces.append(Piece(text: ControlWords.words(text).joined(separator: " "), env: HerVoice.envelope(samples, rate: rate), at: at, end: at + ms, phrases: phrases.map { ($0.means, Double($0.firstMs)) }))
        until = at + ms
    }

    public func talking(now: Double) -> Bool { heldAt != nil || now < until + HerVoice.lagMs }
    /// Whether what she says now is her own sound (the system's voice is not).
    public func known(now: Double) -> Bool {
        let over = pieces.filter { $0.end + HerVoice.lagMs > now }
        return over.contains { !$0.env.isEmpty && $0.at <= now } && !over.contains { $0.env.isEmpty }
    }

    public mutating func hold(now: Double) { if heldAt == nil { heldAt = now } }
    public mutating func goOn(now: Double) {
        guard let held = heldAt else { return }
        let late = now - held
        for i in pieces.indices where pieces[i].end > held {
            if pieces[i].at < held, !pieces[i].env.isEmpty {
                let gone = held - pieces[i].at
                pieces[i].env.removeFirst(min(pieces[i].env.count, Int(gone / 20)))
                pieces[i].phrases = pieces[i].phrases.map { ($0.means, $0.at - gone) }
                pieces[i].at = held
            }
            pieces[i].at += late
            pieces[i].end += late
        }
        if until > held { until += late }
        heldAt = nil
    }

    public mutating func cut(now: Double) {
        let at = heldAt ?? now
        heldAt = nil
        until = -.infinity
        for i in pieces.indices { pieces[i].end = min(pieces[i].end, at) }
    }

    private func around(_ from: Double, _ to: Double) -> [Piece] {
        let over = heldAt ?? .infinity
        return pieces.filter { $0.at < min(to, over) && min($0.end, over) + HerVoice.lagMs > from }
    }

    /// Whether a phrase heard from `from` to `to`, beginning at `phraseAt`, was hers (ears.js spoke). When that is not clear, no.
    public func spoke(_ means: SpottedPhrase.Means, samples: [Float], from: Double, to: Double, phraseAt: Double?) -> Bool {
        let holds = around(from, to).filter { $0.text.range(of: HerVoice.near[means] ?? "$^", options: .regularExpression) != nil }
        if holds.isEmpty {
            // The small recognizer makes a "stop" of other words too ("red button", heard from the middle on): hers when the
            // sound is hers, and no louder than hers comes back here. Not where the whole was written down (no phraseAt).
            guard phraseAt != nil, around(from, to).contains(where: { !$0.env.isEmpty }) else { return false }
            return follows(samples, to: to) >= HerVoice.hersFrom && louder(samples, from: from, to: to) != true
        }
        if holds.contains(where: { $0.env.isEmpty }) { return true }
        let alike = follows(samples, to: to)
        if alike >= HerVoice.hersFrom { return true }
        let said = holds.contains { p in
            p.phrases.contains { w in
                guard w.means == means else { return false }
                let at = p.at + w.at
                return phraseAt.map { $0 - at >= -200 && $0 - at <= HerVoice.lagMs } ?? (at >= from - HerVoice.lagMs && at <= to)
            }
        }
        guard said else { return false }
        return louder(samples, from: from, to: to).map { !$0 } ?? (alike >= 0.5)
    }

    /// Whether these words, heard then, are her own coming back.
    public func echoes(_ text: String, samples: [Float], from: Double, to: Double) -> Bool {
        let said = Set(around(from, to).flatMap { $0.text.split(separator: " ").map(String.init) })
        let heard = ControlWords.words(text)
        let same = Double(heard.filter(said.contains).count) / Double(max(1, heard.count))
        if heard.count >= 4, same >= 0.8 { return true }
        let alike = follows(samples, to: to)
        if alike >= (same >= 0.6 ? 0.6 : HerVoice.hersFrom) { return true }
        // A word or two made of the start of her own "Stop" ("Up."), where she was paused in it.
        return heard.count <= 2 && alike >= 0.5 && around(from, to).contains { p in p.phrases.contains { p.at + $0.at >= from - HerVoice.lagMs && p.at + $0.at <= to } }
    }

    /// How closely the sound that ended at `to` follows her loudness then (0 to 1), whatever the delay up to lagMs.
    func follows(_ samples: [Float], to: Double) -> Double {
        let mic = HerVoice.envelope(samples)
        guard mic.count > 1 else { return 0 }
        let start = to - Double(mic.count) * 20 - HerVoice.lagMs
        var best = 0.0
        for over in heldAt.map({ [$0, .infinity] }) ?? [.infinity] {
            var hers = [Double](repeating: 0, count: mic.count + 40)
            for p in around(start, to) {
                let first = Int(((p.at - start) / 20).rounded())
                for i in p.env.indices where first + i >= 0 && first + i < hers.count && p.at + Double(i) * 20 < min(p.end, over) { hers[first + i] = p.env[i] }
            }
            for at in 0...(hers.count - mic.count) { best = max(best, HerVoice.alike(mic, hers[at..<(at + mic.count)])) }
        }
        return best
    }

    private static func alike(_ a: [Double], _ b: ArraySlice<Double>) -> Double {
        let n = Double(a.count)
        let ma = a.reduce(0, +) / n, mb = b.reduce(0, +) / n
        var ab = 0.0, aa = 0.0, bb = 0.0
        for (x, y) in zip(a, b) { ab += (x - ma) * (y - mb); aa += (x - ma) * (x - ma); bb += (y - mb) * (y - mb) }
        return aa > 0 && bb > 0 ? ab / (aa * bb).squareRoot() : 0
    }

    /// The microphone while nobody is known to speak over her: how much of her comes back, learnt half a second at a time.
    public mutating func heard(_ samples: [Float], now: Double) {
        guard heldAt == nil, known(now: now) else { return window = nil }
        var w = window ?? (from: now, sum: 0, n: 0)
        for s in samples { w.sum += Double(s) * Double(s) }
        w.n += samples.count
        guard now - w.from >= 500 else { return window = w }
        window = nil
        var hers = 0.0, frames = 0
        for p in pieces { for (i, e) in p.env.enumerated() { let t = p.at + Double(i) * 20 + 150; if t >= w.from, t < now { hers += e * e; frames += 1 } } }
        guard frames >= 20, w.n > 0, hers / Double(frames) >= 1e-4 else { return }
        ratios = Array((ratios + [(w.sum / Double(w.n) / (hers / Double(frames))).squareRoot()]).suffix(40))
    }

    /// Whether this sound is louder than her own voice comes back here; nil while that is not known yet.
    public func louder(_ samples: [Float], from: Double, to: Double) -> Bool? {
        guard ratios.count >= 4 else { return nil }
        let back = ratios.sorted()[Int(Double(ratios.count) * 0.4)]
        let loud = HerVoice.envelope(samples).sorted(by: >)
        guard !loud.isEmpty else { return nil }
        let over = heldAt ?? .infinity
        var hers = 0.0
        for p in pieces { for (i, e) in p.env.enumerated() { let t = p.at + Double(i) * 20; if t >= from - HerVoice.lagMs, t < min(to, p.end, over) { hers = max(hers, e) } } }
        return loud[loud.count / 5] > HerVoice.louderBy * back * hers
    }
}
