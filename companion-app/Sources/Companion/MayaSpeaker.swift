import AVFoundation
import CompanionCore
import Foundation

/// What makes Maya's sound from token ids: the Kokoro model run on this Mac. Kept apart so the speaker and its
/// playback do not depend on how the model is run.
protocol MayaModel: AnyObject {
    /// One piece: ids (MayaTokens.ids), the voice's style row for that length, speed 1 = normal. 24 kHz mono samples.
    func sound(ids: [Int64], style: [Float], speed: Float) throws -> [Float]
}

/// Maya's voice on the Mac: a reply is cut into pieces (MayaLexicon.chunks), each piece is made off the main thread
/// and scheduled on an AVAudioEngine player node as soon as it is ready, so the first sentence plays while the next is
/// made. stop() cancels the pieces not yet made and silences the node at once (Stop, ×, barge-in).
final class MayaSpeaker {
    private let engine = AVAudioEngine()
    private let node = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: Double(MayaFiles.rate), channels: 1)!
    private let work = DispatchQueue(label: "maya.voice", qos: .userInitiated)
    /// Bumped by every stop and every new reply: a piece made for an older reply is dropped, not played.
    private var generation = 0
    // A new model gets a new cache. In-flight work can only write to its original cache.
    private var recent = NSCache<NSString, AVAudioPCMBuffer>()
    /// Guards everything that changes here, and the node: checked and scheduled, or stopped, in one go.
    private let lock = NSLock()
    /// The reply being said: what has played of it (`heard`: any piece at all), and who waits for its end.
    private var talking = false
    private var heard = false
    private var playback = MayaPlayback()
    private var onFinish: (() -> Void)?
    private var onFailed: (() -> Void)?

    /// Each piece as it goes to the loudspeaker (its text, sound and rate), for the ears that listen for "stop" meanwhile.
    var onPiece: (String, [Float], Int) -> Void = { _, _, _ in }

    private(set) var lexicon: MayaLexicon?
    private(set) var voice: [Float] = []
    private(set) var model: MayaModel?

    /// Ready only when the model, its voice and the dictionaries are all loaded; until then the Mac's voice speaks.
    var ready: Bool { model != nil && lexicon != nil && !voice.isEmpty }

    init() {
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: format)
        // Posted on the engine's own thread, where nothing of it may be waited for: handled on the main thread.
        NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
            DispatchQueue.main.async { [weak self] in self?.outputChanged() }
        }
    }

    /// The files as downloaded and checked (MayaFiles), and the model that runs them.
    func load(model: MayaModel, voiceFile: URL, gold: URL, silver: URL) throws {
        let raw = try Data(contentsOf: voiceFile)
        let floats = raw.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        let lex = try MayaLexicon(goldJSON: Data(contentsOf: gold), silverJSON: Data(contentsOf: silver))
        lock.lock(); defer { lock.unlock() }
        voice = floats
        lexicon = lex
        recent = NSCache()
        recent.countLimit = 16
        recent.totalCostLimit = 6 * 1024 * 1024
        self.model = model
    }

    /// One short word made off the main thread, as maya.js does after loading: the slowest run (the first) is spent
    /// here, and it shows the model works before she is made the voice. Throws when it made no sound.
    func warmUp() throws {
        lock.lock(); let lexicon = self.lexicon, model = self.model, voice = self.voice; lock.unlock()
        guard let lexicon, let model, !voice.isEmpty, let piece = lexicon.chunks("Hi.").first else { throw OnnxMaya.Failure("Maya's files are not loaded") }
        let ids = MayaTokens.ids(piece.phonemes)
        if try model.sound(ids: ids, style: Array(MayaTokens.style(voice, count: ids.count)), speed: 1).isEmpty {
            throw OnnxMaya.Failure("the model made no sound")
        }
    }

    /// Back to not ready (a load that failed its warm-up): the Mac's voice speaks.
    func unload() {
        stop()
        lock.lock(); defer { lock.unlock() }
        recent = NSCache()
        model = nil
        lexicon = nil
        voice = []
    }

    /// She is saying a reply, or making its first piece.
    var isSpeaking: Bool {
        lock.lock(); defer { lock.unlock() }
        return talking
    }

    private func current(_ g: Int) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return g == generation
    }

    /// What plays, as it plays (24 kHz mono, off the main thread).
    func overhear(_ heard: @escaping (AVAudioPCMBuffer) -> Void) {
        node.installTap(onBus: 0, bufferSize: 2048, format: format) { b, _ in heard(b) }
    }

    /// Silent for a moment, because somebody speaks over her (`true`), and going on where she was.
    func hold(_ on: Bool) {
        lock.lock(); defer { lock.unlock() }
        guard talking else { return }
        if on { node.pause() } else { node.play() }
    }

    func stop() {
        lock.lock(); defer { lock.unlock() }
        silence()
    }

    /// On lock: the reply is dropped, the node cleared and the engine paused, so it does not hold the sound output.
    private func silence() {
        generation += 1
        talking = false
        onFinish = nil
        onFailed = nil
        node.stop()
        if engine.isRunning { engine.pause() }
    }

    // The shared recordings include a quiet cue where appropriate.
    private lazy var recordingIndex: [String: String] = {
        guard let dir = Bundle.main.resourceURL?.appendingPathComponent("maya-replies"),
              let data = try? Data(contentsOf: dir.appendingPathComponent("index.json")),
              let index = try? JSONDecoder().decode([String: String].self, from: data) else { return [:] }
        return index
    }()
    private let clips = NSCache<NSString, AVAudioPCMBuffer>()

    private func recording(for text: String, index: [String: String]) -> AVAudioPCMBuffer? {
        let key = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            .replacingOccurrences(of: "’", with: "'")
            .replacingOccurrences(of: "[.!,]+$", with: "", options: .regularExpression)
        guard let name = index[key] else { return nil }
        if let cached = clips.object(forKey: name as NSString) { return cached }
        guard let dir = Bundle.main.resourceURL?.appendingPathComponent("maya-replies"),
              let file = try? AVAudioFile(forReading: dir.appendingPathComponent(name)),
              file.processingFormat == format, file.length > 0, file.length < 240000,
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(file.length)) else { return nil }
        do { try file.read(into: buffer) } catch { return nil }
        guard buffer.frameLength == buffer.frameCapacity else { return nil }
        clips.setObject(buffer, forKey: name as NSString)
        return buffer
    }

    /// Says text. On the main thread, once, when the reply is over: onFinish, or onFailed when none of it was heard (no
    /// piece could be made, or the sound output changed first); neither after stop(). False when Maya is not ready or the
    /// sound does not start, so the caller speaks with the Mac's voice instead.
    func speak(_ text: String, onFinish: (() -> Void)?, onFailed: @escaping () -> Void) -> Bool {
        let index = recordingIndex
        let recording = self.recording(for: text, index: index)
        guard recording != nil || ready else { return false }
        let voice = self.voice
        lock.lock(); defer { lock.unlock() }
        silence()
        do { try engine.start() } catch { return false }
        node.play()
        talking = true
        heard = false
        playback = MayaPlayback()
        self.onFinish = onFinish
        self.onFailed = onFailed
        let g = generation
        if let recording {
            // The lock is held here. Schedule directly to avoid reacquiring it.
            enqueue(recording, g, text)
            _ = playback.finishedMaking()
            return true
        }
        guard let lexicon, let model else { silence(); return false }
        let cache = recent
        work.async { [weak self] in
            var afterGreeting = false
            for piece in lexicon.chunks(text) {
                guard let self, self.current(g) else { return }
                let key = piece.phonemes as NSString
                if let cached = self.recording(for: piece.text, index: index) ?? cache.object(forKey: key) {
                    self.schedule(cached, g, piece.text)
                    afterGreeting = piece.greeting
                    continue
                }
                let ids = MayaTokens.ids(piece.phonemes)
                // The pinned FP16 model gives no numbers for about one sentence in thirty, and does at a speed a little off:
                // she stopped in the middle of her answer there (companion-cross/src/maya.js does the same).
                var made: [Float]?
                for speed: Float in [1, 0.97, 1.03, 0.94] where self.current(g) {
                    made = try? model.sound(ids: ids, style: Array(MayaTokens.style(voice, count: ids.count)), speed: speed)
                    if made?.allSatisfy(\.isFinite) == true { break }
                }
                // Cut for the pieces beside it: not kept for another answer.
                let trims = afterGreeting
                let samples = MayaPause.trimmed(made ?? [], greeting: piece.greeting, afterGreeting: afterGreeting)
                afterGreeting = piece.greeting
                guard !samples.isEmpty, samples.allSatisfy(\.isFinite),
                      let buffer = AVAudioPCMBuffer(pcmFormat: self.format, frameCapacity: AVAudioFrameCount(samples.count)) else { break }
                buffer.frameLength = AVAudioFrameCount(samples.count)
                samples.withUnsafeBufferPointer { buffer.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
                if !piece.greeting && !trims && samples.count <= 4 * MayaFiles.rate && self.current(g) {
                    cache.setObject(buffer, forKey: key, cost: samples.count * MemoryLayout<Float>.stride)
                }
                self.schedule(buffer, g, piece.text)
            }
            DispatchQueue.main.async { [weak self] in self?.step(g, played: false) }
        }
        return true
    }

    /// A made piece to the player, unless its reply was stopped: looked at and scheduled on one lock, so it never lands
    /// in the next reply. The player's callback takes no lock itself: node.stop() may wait for it.
    private func schedule(_ buffer: AVAudioPCMBuffer, _ g: Int, _ text: String) {
        lock.lock(); defer { lock.unlock() }
        guard g == generation else { return }
        enqueue(buffer, g, text)
    }

    /// Her sound goes to what tells her voice from the person's (HerVoice), a recording as well as a made piece.
    private func enqueue(_ buffer: AVAudioPCMBuffer, _ g: Int, _ text: String) {
        if let data = buffer.floatChannelData { onPiece(text, Array(UnsafeBufferPointer(start: data[0], count: Int(buffer.frameLength))), MayaFiles.rate) }
        playback.scheduled()
        node.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            DispatchQueue.main.async { [weak self] in self?.step(g, played: true) }
        }
    }

    /// Main thread: a piece has played, or (`played` false) no more are coming. The reply may be over (MayaPlayback).
    private func step(_ g: Int, played: Bool) {
        lock.lock()
        guard g == generation else { return lock.unlock() }
        if played { heard = true }
        let over = played ? playback.played() : playback.finishedMaking()
        lock.unlock()
        if over { end(g) }
    }

    /// Main thread: the reply is over; who waits on it is told, off the lock.
    private func end(_ g: Int) {
        lock.lock()
        guard g == generation else { return lock.unlock() }
        let tell = heard ? onFinish : onFailed
        silence()
        lock.unlock()
        tell?()
    }

    /// Main thread: the sound output changed (headphones in or out) and the engine stopped itself, so the pieces waiting
    /// would never play: the reply ends here.
    private func outputChanged() {
        lock.lock()
        let cut = talking && !engine.isRunning
        let g = generation
        lock.unlock()
        if cut { end(g) }
    }
}
