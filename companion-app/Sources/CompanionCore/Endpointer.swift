import Foundation

/// When the person has stopped talking, by the sound (voice activity detection), for the Mac's hands-free listening
/// (VoiceListener, VoiceController): the same rule and thresholds as the Windows Companion's endpointing
/// (companion-cross/src/vad.js), on the same sound, 16 kHz mono 16-bit samples in 20 ms frames. The Mac's microphone
/// gives floats at its own rate; VoiceListener converts them to this format (as it already did for whisper) so the
/// numbers below mean what they mean on Windows. Energy against a noise floor that follows the room: speech starts after
/// 3 loud frames in a row; after 300 ms of quiet it pauses (the words so far may be the final: VoiceListener's early
/// final); after 1.5 s of quiet it ends. Time is the audio's own, so it is tested on made-up sound. It keeps no audio:
/// it says which samples hold the speech (`speech(tailMs:)`), from just before it began to just after it ended.
public struct Endpointer {
    public static let rate = 16_000
    /// 20 ms.
    public static let frame = 320
    /// The quiet that ends a request whose words so far read as finished, and the longer one when they do not ("Hi,
    /// please open…": Incomplete.isUnfinished), so a person who stops to think is not cut off and sent as two requests.
    public static let finishedEndMs = 1500
    public static let unfinishedEndMs = 3000

    public enum Kind: Equatable { case start, pause, resume, end }

    public struct Event: Equatable {
        public let kind: Kind
        /// When, in ms of audio since the first sample.
        public let atMs: Int
        public init(_ kind: Kind, atMs: Int) {
            self.kind = kind
            self.atMs = atMs
        }
    }

    public let pauseMs: Int
    public let endMs: Int
    public let prerollMs: Int
    /// Quieter than this (RMS of 16-bit samples) is never speech.
    public let minRms: Double
    public let startFrames: Int
    /// The room's loudness when nobody talks (RMS), followed on every quiet frame.
    public private(set) var floor: Double
    /// Samples heard so far, in whole frames.
    public private(set) var samples = 0
    /// Speech was heard.
    public private(set) var started = false
    private var lastSpeech = 0 // in samples
    private var keptFrom = 0 // in samples
    private var run = 0 // loud frames in a row
    private var paused = false
    private var ended = false
    private var sum: Double = 0 // the frame being filled: its squares
    private var count = 0

    public init(pauseMs: Int = 300, endMs: Int = Endpointer.finishedEndMs, prerollMs: Int = 300, minRms: Double = 300, startFrames: Int = 3, floor: Double? = nil) {
        self.pauseMs = pauseMs
        self.endMs = endMs
        self.prerollMs = prerollMs
        self.minRms = minRms
        self.startFrames = startFrames
        self.floor = floor ?? minRms / 3
    }

    public var nowMs: Int { Endpointer.ms(samples) }
    /// In a pause now.
    public var isPaused: Bool { paused }
    /// A sound that never pauses raises the room's quiet.
    public mutating func raiseFloor(to rms: Double) { floor = max(floor, rms) }

    /// Where the speech last ended, in ms of audio.
    public var speechEndMs: Int { Endpointer.ms(lastSpeech) }
    /// How long it has been quiet since the speech, in ms of audio: nil before any speech, 0 while someone talks.
    public var quietMs: Int? { started ? nowMs - speechEndMs : nil }

    private static func ms(_ samples: Int) -> Int { Int((Double(samples) * 1000 / Double(rate)).rounded()) }

    /// Adds samples (any number: a frame left over waits for the next ones); returns what happened, in order.
    @discardableResult
    public mutating func push<S: Sequence>(_ chunk: S) -> [Event] where S.Element == Int16 {
        var events: [Event] = []
        for s in chunk {
            let v = Double(s)
            sum += v * v
            count += 1
            if count == Endpointer.frame { frameDone(&events) }
        }
        return events
    }

    private mutating func frameDone(_ events: inout [Event]) {
        let e = (sum / Double(count)).squareRoot()
        sum = 0
        count = 0
        samples += Endpointer.frame
        let loud = e > max(minRms, floor * 3)
        if !loud { floor = floor * 0.95 + e * 0.05 }
        run = loud ? run + 1 : 0
        if loud, !started, run >= startFrames {
            started = true
            // From the pre-roll on: up to this many frames before and with this one (vad.js keeps the same).
            let before = Int((Double(prerollMs) / 20).rounded(.up)) + startFrames
            keptFrom = max(0, samples - before * Endpointer.frame)
            events.append(Event(.start, atMs: nowMs))
        }
        if loud, started {
            lastSpeech = samples
            if paused {
                paused = false
                events.append(Event(.resume, atMs: nowMs))
            }
            ended = false
        }
        if started, !loud {
            let quiet = nowMs - speechEndMs
            if !paused, quiet >= pauseMs {
                paused = true
                events.append(Event(.pause, atMs: nowMs))
            }
            if !ended, quiet >= endMs {
                ended = true
                events.append(Event(.end, atMs: nowMs))
            }
        }
    }

    /// The samples that hold the speech, with its pre-roll before and `tailMs` of what followed (as far as heard), as
    /// sample offsets from the first sample pushed; nil when no speech was heard.
    public func speech(tailMs: Int = 200) -> Range<Int>? {
        guard started else { return nil }
        let until = min(samples, max(keptFrom, lastSpeech + tailMs * Endpointer.rate / 1000))
        return keptFrom..<until
    }

    /// The quiet that ends a hands-free request after these words so far: longer while they read as unfinished.
    public static func endMs(after text: String) -> Int {
        Incomplete.isUnfinished(text) ? unfinishedEndMs : finishedEndMs
    }

    /// Whether a hands-free request is over once words were heard (VoiceController): `soundQuiet`, the seconds of quiet
    /// after the voice by the sound (an endpointer's quietMs; nil when the sound never read as speech), reached the wait
    /// for these words (endMs(after:)); or `fallbackQuiet`, the older measure (the time since the last new words, or since
    /// the last loud buffer), passed 2.5 s, or that wait when it is longer.
    public static func requestOver(after words: String, soundQuiet: Double?, fallbackQuiet: Double) -> Bool {
        let wait = Double(endMs(after: words)) / 1000
        return (soundQuiet ?? 0) >= wait || fallbackQuiet > max(2.5, wait)
    }

    /// The wake word's rolling recognition request (WakeListener): while no result holds the name with words after it,
    /// over after 2.5 s without a loud buffer (`loudQuiet`), as it always was, so listening for the name is unchanged;
    /// once one does ("Hey Maya, open Notes"), over as that request's words are (requestOver), since the wake is then
    /// waiting only for the person to finish (Low sensitivity takes the final result). Never past 12 s.
    public static func wakeRequestOver(afterName: String?, soundQuiet: Double?, loudQuiet: Double, elapsed: Double) -> Bool {
        if elapsed > 12 { return true }
        guard let words = afterName, !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return loudQuiet > 2.5 }
        return requestOver(after: words, soundQuiet: soundQuiet, fallbackQuiet: loudQuiet)
    }
}
