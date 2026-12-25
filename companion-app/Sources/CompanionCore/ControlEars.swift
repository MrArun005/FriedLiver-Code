import Foundation

/// "Stop", "wait" and "go on" without her name, while Maya speaks or a task runs: as companion-cross/src/ears.js
/// ControlEars, with the same rules and thresholds. These ears can only stop, hold, or let go of what the person held:
/// they never start a request, answer a card or allow anything.
///
/// As soon as a voice begins over hers she is silent and the work begins no further step (`onHush`); while she is quiet,
/// the same at a word that may be one (`onPause`). Then the small recognizer says what it was when the word was said on its
/// own, else `transcribe` does from the whole. What nobody can tell stays held, and the person is asked (`onUnsure`).
/// Used on one queue; time is in ms on `now`'s clock. The sound is in memory only and dropped after each look.
public final class ControlEars {
    public typealias Means = SpottedPhrase.Means
    public struct Taken: Equatable {
        public let means: Means
        public let heard: String
        /// When the sound of the word ended, and when it was taken.
        public let wordEndAt: Double
        public let at: Double
        /// "small" or "whole": which recognizer.
        public let by: String
    }

    static let pauseMs = 100, endMs = 350, minMs = 120, wordMs = 220, maxMs = 2500, againMs = 1500
    static let bargeMs = 160, bargeWaitMs = 4000.0, namedMs = 1500.0, misfires = 2, edgesMs = 400, unheardMs = 250
    static let leadMs = 600, tailMs = 300, sureMs = 200, settleMs = 500, doubtMs = 5000.0, sameMs = 1200.0
    static let prerollMs = 360
    /// Where nobody hears the whole (no recognizer for the Mac's language, Dictation off): a word this soon after the voice
    /// began counts too ("Maya, stop"): a needless stop is better than one that is only asked about.
    static let aloneMs = 1000
    /// So long after the voice nobody has heard the whole yet: such a word counts, before the 5 s in which others wait.
    static let lateMs = 1500.0

    public var onControl: (Taken) -> Void = { _ in }
    public var onPause: () -> Void = {}
    public var onResume: () -> Void = {}
    public var onUnsure: (String) -> Void = { _ in }
    public var onHush: () -> Void = {}
    public var onGoOn: () -> Void = {}
    /// Words over her that are none of these: she stays silent.
    public var onWords: (String) -> Void = { _ in }
    public var onDropped: (String, String) -> Void = { _, _ in }
    /// The whole of what was said, as words; `plain`: without telling the recognizer what to expect. nil in `done`: not known.
    public var transcribe: ((_ samples: [Float], _ plain: Bool, _ done: @escaping (String?) -> Void) -> Void)?
    /// False while something else hears the person already.
    public var allowed: () -> Bool = { true }
    public var her = HerVoice()

    private let spotter: PhraseSpotter?
    private let now: () -> Double
    public private(set) var on = false
    private var gen = 0
    private var part = 0

    private final class Stretch {
        let startMs: Int, spotMs: Int
        var fed: Double = 0
        var pads: [Double] = []
        var froms: [Int]
        var taken: Means?
        var goes = false
        var over = false
        var noneAt: Double?
        var overAt: Double?
        var doubt: (means: Means, phrase: String, at: Double, starts: Bool, near: Bool, last: Double)?
        init(startMs: Int, spotMs: Int) { self.startMs = startMs; self.spotMs = spotMs; froms = [startMs] }
    }
    private struct Look { let samples: [Float]; let part: Int?; let stretch: Stretch?; let wordEndAt, from, to: Double }

    private var ep = Endpointer(pauseMs: ControlEars.pauseMs, endMs: ControlEars.endMs)
    private var floorKept: Double?
    /// The sound since `ep` began, from `soundFrom` (ms) on: before speech only the last prerollMs.
    private var sound: [Float] = []
    private var soundFrom = 0
    private var startMs = 0
    private var lookedMs = 0
    private var stretch: Stretch?
    private var busy = false
    private var waiting: [Look] = []
    private var took: (means: Means, at: Double)?
    private var barge: (at: Double, named: Double?)?
    private var missed = (answer: -1, n: 0)

    public init(spotter: PhraseSpotter?, now: @escaping () -> Double) {
        self.spotter = spotter
        self.now = now
    }

    public func start() {
        guard !on else { return }
        on = true
        gen += 1
        floorKept = nil
        fresh()
    }

    public func stop() {
        on = false
        gen += 1
        waiting = []
        busy = false
        barge = nil
        spotter?.close()
        stretch = nil
        fresh()
    }

    private func fresh() {
        if ep.samples > 0 { floorKept = ep.floor }
        ep = Endpointer(pauseMs: ControlEars.pauseMs, endMs: ControlEars.endMs, floor: floorKept)
        sound = []
        soundFrom = 0
        lookedMs = 0
        part += 1
    }

    private func cut(fromMs: Int, toMs: Int) -> [Float] {
        let a = max(0, (fromMs - soundFrom) * 16), b = min(sound.count, max(0, (toMs - soundFrom) * 16))
        return a < b ? Array(sound[a..<b]) : []
    }

    private func trim(toLastMs ms: Int) {
        let extra = sound.count / 16 - ms
        guard extra > 0 else { return }
        sound.removeFirst(extra * 16)
        soundFrom += extra
    }

    /// The microphone's sound as it comes: 16 kHz, -1 to 1.
    public func push(_ samples: [Float]) {
        guard on, !samples.isEmpty else { return }
        let at = now()
        if barge == nil { her.heard(samples, now: at) }
        sound.append(contentsOf: samples)
        let events = ep.push(samples.map { Int16(max(-1, min(1, $0)) * 32767) })
        if let began = events.first(where: { $0.kind == .start }) {
            startMs = began.atMs - 60
            lookedMs = startMs
            trim(toLastMs: ep.nowMs - startMs + 300)
            let st = Stretch(startMs: startMs, spotMs: soundFrom)
            stretch = st
            spotter?.open()
            feed(st, sound)
        } else if let st = stretch, !st.over { feed(st, samples) }
        if !ep.started { trim(toLastMs: ControlEars.prerollMs) }
        if let st = stretch, let doubt = st.doubt, at - doubt.at > ControlEars.doubtMs || (doubt.near && at - (st.overAt ?? at) > ControlEars.lateMs) { unheard(st) }
        for event in events {
            switch event.kind {
            case .start: break
            case .resume:
                part += 1
                stretch?.froms.append(event.atMs - 20)
            case .pause:
                if let st = stretch {
                    st.pads.append(st.fed)
                    st.fed += Double(ControlEars.settleMs)
                    spotted(st, spotter?.push([Float](repeating: 0, count: ControlEars.settleMs * 16)) ?? [])
                }
                if ep.speechEndMs - startMs >= ControlEars.wordMs { look(quietMs: ep.nowMs - ep.speechEndMs, part: part) }
            case .end:
                let long = ep.speechEndMs - startMs
                if long >= ControlEars.minMs, long < ControlEars.wordMs { look(quietMs: ep.nowMs - ep.speechEndMs, part: part) }
                if let st = stretch {
                    st.over = true
                    st.overAt = at
                    sure(st)
                    if transcribe == nil { unheard(st) }
                }
                let kept = part
                fresh()
                part = kept
                if let b = barge, b.named == nil, !busy { goOn() }
                return
            }
        }
        if let st = stretch, !st.over { sure(st) }
        if ep.started, !ep.isPaused, barge == nil, ep.speechEndMs - startMs >= ControlEars.bargeMs, mayHush(), overHer() {
            barge = (at, nil)
            her.hold(now: at)
            onHush()
        }
        if let b = barge, !busy {
            if let named = b.named { if !ep.started, at - named > ControlEars.namedMs { words("") } } else if at - b.at > ControlEars.bargeWaitMs { goOn() }
        }
        if ep.started, ep.nowMs - lookedMs >= ControlEars.maxMs {
            look(quietMs: 0, part: nil)
            lookedMs = ep.nowMs - (ControlEars.maxMs - ControlEars.againMs)
            trim(toLastMs: ControlEars.maxMs)
            if ep.nowMs - startMs > 10_000 { ep.raiseFloor(to: HerVoice.envelope(sound).sorted()[safe: sound.count / 320 / 10].map { $0 * 32768 } ?? 0) }
        }
    }

    // MARK: - The small recognizer

    private func feed(_ st: Stretch, _ samples: [Float]) {
        st.fed += Double(samples.count) / 16
        spotted(st, spotter?.push(samples) ?? [])
    }

    /// A moment in what the small recognizer heard, by the sound's own clock: without the quiet it was given to decide.
    private func when(_ st: Stretch, _ ms: Int) -> Double {
        Double(st.spotMs + ms) - st.pads.reduce(0) { $0 + max(0, min(Double(ControlEars.settleMs), Double(ms) - $1)) }
    }

    /// Whether a word there is the first of what was said, or the first after a pause ("Maya … stop").
    private func opens(_ st: Stretch, _ at: Double, within ms: Int = ControlEars.leadMs) -> Bool { st.froms.contains { at > Double($0) - 150 && at - Double($0) <= Double(ms) } }

    private func spotted(_ st: Stretch, _ phrases: [SpottedPhrase]) {
        for w in phrases {
            guard on, allowed(), st.taken != .stop, st.taken != w.means else { continue }
            let first = when(st, w.firstMs), last = when(st, w.lastMs)
            if w.means == .go {
                st.goes = opens(st, first)
                continue
            }
            if w.means == .none {
                st.noneAt = last
                if let d = st.doubt, abs(d.last - last) < 400 {
                    st.doubt?.starts = false
                    st.doubt?.near = false
                }
                continue
            }
            let to = now()
            if her.spoke(w.means, samples: sound, from: to - Double(sound.count) / 16, to: to, phraseAt: to - (Double(ep.nowMs) - first)) {
                onDropped("her own voice", w.phrase)
                continue
            }
            let was = st.doubt
            let told = !(st.noneAt.map { abs($0 - last) < 400 } ?? false)
            st.doubt = (w.means, w.phrase, was?.at ?? to, told && opens(st, first), told && opens(st, first, within: ControlEars.aloneMs), last)
            if was == nil { onPause() }
            sure(st)
        }
    }

    /// Said on its own, but for an "it" or "that": it counts, before the whole was looked at.
    private func sure(_ st: Stretch) {
        guard let d = st.doubt, d.starts, Double(ep.speechEndMs) - d.last <= Double(ControlEars.tailMs) else { return }
        let quiet = ep.nowMs - ep.speechEndMs
        guard st.over || (ep.isPaused && quiet >= ControlEars.sureMs) else { return }
        taken(st, d.means, d.phrase, now() - Double(quiet))
    }

    private func taken(_ st: Stretch, _ means: Means, _ phrase: String, _ wordEndAt: Double) {
        st.taken = means
        st.doubt = nil
        take(means, phrase, wordEndAt, "small")
    }

    private func take(_ means: Means, _ heard: String, _ wordEndAt: Double, _ by: String) {
        let at = now()
        if let took, took.means == means, at - took.at < ControlEars.sameMs { return }
        took = (means, at)
        barge = nil
        onControl(Taken(means: means, heard: heard, wordEndAt: wordEndAt, at: at, by: by))
    }

    /// Nobody hears the whole of it: near the start of the words it counts; else it stays held, and she asks.
    private func unheard(_ st: Stretch) {
        guard let d = st.doubt, d.near else { return unsure(st) }
        taken(st, d.means, d.phrase, now())
    }

    private func unsure(_ st: Stretch) {
        guard let d = st.doubt else { return }
        st.doubt = nil
        onUnsure(d.phrase)
    }

    // MARK: - Over her

    private func overHer() -> Bool {
        let at = now()
        return her.louder(Array(sound.suffix(ControlEars.bargeMs * 16)), from: at - Double(ControlEars.bargeMs), to: at) != false
    }

    private func mayHush() -> Bool {
        guard her.known(now: now()), allowed() else { return false }
        if missed.answer != her.answer { missed = (her.answer, 0) }
        return missed.n < ControlEars.misfires
    }

    private func goOn() {
        barge = nil
        missed.n += 1
        her.goOn(now: now())
        onGoOn()
    }

    private func words(_ text: String) {
        barge = nil
        onWords(text)
    }

    // MARK: - The whole of it

    private func look(quietMs: Int, part: Int?) {
        let samples = Array(cut(fromMs: 0, toMs: part == nil ? ep.nowMs : ep.speechEndMs + 100).suffix(ControlEars.maxMs * 16))
        let at = now()
        let job = Look(samples: samples, part: part, stretch: stretch, wordEndAt: at - Double(quietMs), from: at - Double(samples.count) / 16, to: at)
        guard busy else { return run(job) }
        // More of the same words replaces the shorter look at them; anything else waits its turn: none is dropped.
        if let last = waiting.last, last.stretch === job.stretch, part != nil, last.part != nil { waiting.removeLast() }
        waiting.append(job)
    }

    private func run(_ job: Look) {
        guard let transcribe, allowed() else {
            // Nobody hears the whole: a word the small recognizer was not sure of stays held once the voice is over.
            settle(job, nil, plain: nil)
            return
        }
        busy = true
        let g = gen
        transcribe(job.samples, false) { [weak self] text in
            guard let self, g == self.gen, self.on else { return }
            guard ControlWords.means(text ?? "") == .go, job.stretch?.goes != true else { return self.settle(job, text, plain: nil) }
            // "Go on" lets something begin: heard a second time without being told to expect it.
            transcribe(job.samples, true) { [weak self] again in
                guard let self, g == self.gen, self.on else { return }
                self.settle(job, text, plain: again)
            }
        }
    }

    private func settle(_ job: Look, _ heard: String?, plain: String?) {
        decide(job, heard, plain: plain)
        busy = false
        if !waiting.isEmpty { return run(waiting.removeFirst()) }
        if on, let b = barge, b.named == nil, !ep.started { goOn() }
    }

    private func decide(_ job: Look, _ heard: String?, plain: String?) {
        guard allowed() else { return onDropped("not now", "") }
        let text = (heard ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let st = job.stretch
        let spotted: ControlWords.Spotted = st?.doubt.map { job.to >= $0.at } == true ? ControlWords.spotted(text) : .nothing
        var means = ControlWords.means(text)
        if case .word(let m) = spotted { means = m }
        if let taken = st?.taken, !(means == .stop && taken == .wait) { return }
        if means != .stop, means != .wait, let st, let d = st.doubt {
            if ControlWords.real(text).isEmpty {
                // Nothing could be written down, but the small one heard it: at the start of the words it counts.
                if d.starts, heard != nil || st.over || !ep.started { return taken(st, d.means, d.phrase, job.wordEndAt) }
                if heard != nil { unsure(st) } else if st.over || !ep.started { unheard(st) }
            } else if job.to >= d.at, spotted == .ask, barge == nil,
                      !(her.talking(now: now()) && her.echoes(text, samples: job.samples, from: job.from, to: job.to)) {
                // The word is there, and it is not plain what was meant: it stays held, and she asks.
                unsure(st)
            } else if job.to >= d.at {
                st.doubt = nil
                if barge == nil { onResume() }
            }
        }
        guard let means else {
            let at = now()
            if !her.talking(now: at) || (!her.known(now: at) && barge == nil) { return onDropped("other words", text) }
            let voiceMs = job.samples.count / 16 - ControlEars.edgesMs
            // Nobody heard the whole of a voice over her: somebody all the same, when it was long enough for a word.
            if heard == nil, barge != nil, voiceMs >= ControlEars.unheardMs { return words("") }
            if ControlWords.real(text).isEmpty, !(barge != nil && ControlWords.words(text).count > 1 && voiceMs >= ControlEars.unheardMs) { return onDropped("no words", text) }
            if barge != nil, ControlWords.onlyAround(text) {
                if barge?.named == nil { barge?.named = at }
                return onDropped("goes on", text)
            }
            if her.echoes(text, samples: job.samples, from: job.from, to: job.to) || (barge == nil && her.louder(job.samples, from: job.from, to: job.to) == false) { return onDropped("her own words", text) }
            return words(text)
        }
        if means == .go {
            if job.part != nil, job.part != part { return onDropped("they went on", text) }
            if st?.goes != true, ControlWords.means(plain ?? "") != .go { return onDropped("not sure", text) }
        }
        if her.spoke(means, samples: job.samples, from: job.from, to: job.to, phraseAt: nil) { return onDropped("her own voice", text) }
        st?.taken = means
        st?.doubt = nil
        take(means, text, job.wordEndAt, "whole")
    }
}

private extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
