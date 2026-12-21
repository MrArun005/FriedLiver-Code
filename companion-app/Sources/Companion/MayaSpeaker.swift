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
    private let lock = NSLock()

    private(set) var lexicon: MayaLexicon?
    private(set) var voice: [Float] = []
    private(set) var model: MayaModel?

    /// Ready only when the model, its voice and the dictionaries are all loaded; until then the Mac's voice speaks.
    var ready: Bool { model != nil && lexicon != nil && !voice.isEmpty }

    init() {
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: format)
    }

    /// The files as downloaded and checked (MayaFiles), and the model that runs them.
    func load(model: MayaModel, voiceFile: URL, gold: URL, silver: URL) throws {
        let raw = try Data(contentsOf: voiceFile)
        let floats = raw.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        let lex = try MayaLexicon(goldJSON: Data(contentsOf: gold), silverJSON: Data(contentsOf: silver))
        lock.lock(); defer { lock.unlock() }
        voice = floats
        lexicon = lex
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
        model = nil
        lexicon = nil
        voice = []
    }

    private func current(_ g: Int) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return g == generation
    }

    func stop() {
        lock.lock(); generation += 1; lock.unlock()
        node.stop()
    }

    /// Says text; onFinish runs on the main thread once every piece has been made and played, also when the last one
    /// failed (not after stop()). False when Maya
    /// is not ready, so the caller speaks with the Mac's voice instead.
    @discardableResult
    func speak(_ text: String, onFinish: (() -> Void)?) -> Bool {
        guard ready, let lexicon, let model else { return false }
        stop()
        lock.lock(); let g = generation; lock.unlock()
        let voice = self.voice
        do {
            if !engine.isRunning { try engine.start() }
        } catch {
            return false
        }
        node.play()
        // The reply is over when every piece has been made (or failed) and every one scheduled has played: onFinish
        // fires then, once, even when the last piece failed or none could be made (MayaPlayback).
        let playback = Playback()
        let finish: () -> Void = { [weak self] in
            guard let self, self.current(g), let onFinish else { return }
            DispatchQueue.main.async(execute: onFinish)
        }
        work.async { [weak self] in
            guard let self else { return }
            let pieces = lexicon.chunks(text)
            for piece in pieces {
                guard self.current(g) else { return }
                let ids = MayaTokens.ids(piece.phonemes)
                guard let samples = try? model.sound(ids: ids, style: Array(MayaTokens.style(voice, count: ids.count)), speed: 1),
                      !samples.isEmpty, self.current(g),
                      let buffer = AVAudioPCMBuffer(pcmFormat: self.format, frameCapacity: AVAudioFrameCount(samples.count)) else { continue }
                buffer.frameLength = AVAudioFrameCount(samples.count)
                samples.withUnsafeBufferPointer { buffer.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
                playback.change { $0.scheduled(); return false }
                self.node.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { _ in
                    if playback.change({ $0.played() }) { finish() }
                }
            }
            if playback.change({ $0.finishedMaking() }) { finish() }
        }
        return true
    }

    /// MayaPlayback for one reply, shared by the making queue and the player's callbacks.
    private final class Playback {
        private var state = MayaPlayback()
        private let lock = NSLock()
        @discardableResult
        func change(_ body: (inout MayaPlayback) -> Bool) -> Bool {
            lock.lock(); defer { lock.unlock() }
            return body(&state)
        }
    }
}
