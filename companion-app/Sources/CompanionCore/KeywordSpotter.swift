import CSherpa
import Foundation

/// A few phrases ("stop", "maya wait", "hold on"…) heard as they are said, by a small recognizer that knows nothing else:
/// the same model, phrases and thresholds as companion-cross/src/keywords-worker.js (companion-cross/keywords). On this
/// Mac only, in memory only. Used on one queue.
public final class KeywordSpotter: PhraseSpotter {
    public struct Failure: LocalizedError {
        public let errorDescription: String?
        init(_ why: String) { errorDescription = why }
    }

    /// The model looks at 320 ms at a time, and a short word that falls badly across two looks is missed: each stretch is
    /// heard twice, the second time half a look later (docs/VOICE.md).
    static let shiftsMs = [0, 160]

    private let spotter: OpaquePointer
    private var streams: [UnsafeRawPointer] = []

    /// `libraries`: the folder with libonnxruntime and libsherpa-onnx-c-api; `model`: the one with the model and keywords.txt.
    public init(libraries: URL, model: URL) throws {
        #if os(macOS)
        let ext = "dylib"
        #else
        let ext = "so"
        #endif
        var error = [CChar](repeating: 0, count: 256)
        let file = { (f: String) in model.appendingPathComponent(f).path }
        guard let made = cs_open(libraries.appendingPathComponent("libonnxruntime.\(ext)").path, libraries.appendingPathComponent("libsherpa-onnx-c-api.\(ext)").path,
                                 file("encoder.int8.onnx"), file("decoder.int8.onnx"), file("joiner.int8.onnx"), file("tokens.txt"), file("keywords.txt"), 1.5, 0.1, &error)
        else { throw Failure(String(cString: error)) }
        spotter = made
        // The first look is the slowest: spent on silence.
        open()
        _ = push([Float](repeating: 0, count: 16_000))
        close()
    }

    deinit {
        close()
        cs_close(spotter)
    }

    private func make() -> [UnsafeRawPointer] {
        KeywordSpotter.shiftsMs.compactMap { ms in
            guard let s = cs_stream(spotter) else { return nil }
            if ms > 0 { cs_accept(spotter, s, [Float](repeating: 0, count: ms * 16), Int32(ms * 16)) }
            return s
        }
    }

    private func look(_ streams: [UnsafeRawPointer], _ samples: [Float]) -> [SpottedPhrase] {
        var found: [SpottedPhrase] = []
        var phrase = [CChar](repeating: 0, count: 64)
        var first: Float = 0, last: Float = 0
        for (i, s) in streams.enumerated() {
            cs_accept(spotter, s, samples, Int32(samples.count))
            while cs_next(spotter, s, &phrase, 64, &first, &last) == 1 {
                let said = String(cString: phrase)
                guard let cut = said.firstIndex(of: "_"), let means = SpottedPhrase.Means(rawValue: String(said[..<cut])) else { continue }
                let ms = { (t: Float) in Int((t * 1000).rounded()) - KeywordSpotter.shiftsMs[i] }
                found.append(SpottedPhrase(means: means, phrase: said[said.index(after: cut)...].replacingOccurrences(of: "_", with: " "), firstMs: ms(first), lastMs: ms(last)))
            }
        }
        return found
    }

    public func open() {
        close()
        streams = make()
    }

    public func push(_ samples: [Float]) -> [SpottedPhrase] { streams.isEmpty || samples.isEmpty ? [] : look(streams, samples) }

    public func close() {
        for s in streams { cs_stream_free(spotter, s) }
        streams = []
    }

    public func hear(_ samples: [Float]) -> [SpottedPhrase] {
        let two = make()
        defer { for s in two { cs_stream_free(spotter, s) } }
        let lead = 300 // a word at the very start is heard only after a little quiet
        _ = look(two, [Float](repeating: 0, count: lead * 16))
        return (look(two, samples) + look(two, [Float](repeating: 0, count: 8000))).map { SpottedPhrase(means: $0.means, phrase: $0.phrase, firstMs: $0.firstMs - lead, lastMs: $0.lastMs - lead) }
    }
}
