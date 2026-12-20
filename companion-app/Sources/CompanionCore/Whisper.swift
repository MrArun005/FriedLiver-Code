import Foundation

/// whisper.cpp (MIT) for the request after the wake word, as an option on the Mac (Wake Word › Accurate Speech): the
/// same pinned model and arguments as the Windows Companion (companion-cross/src/whisper.js). CI's bench on a Mac
/// runner measured it at a third of the on-device recognizer's word error rate (docs/VOICE.md). No AppKit here: tested.
public enum WhisperModel {
    /// Hugging Face's whisper.cpp models at one commit: the bytes behind the URL cannot change.
    public static let commit = "5359861c739e955e79d9a303bcbc70fb988958b1"
    public static let file = "ggml-base.en-q8_0.bin"
    public static let bytes = 81_781_811
    public static let sha256 = "a4d4a0768075e13cfd7e19df3ae2dbc4a68d37d36a7dad45e8410c9a34f8c87e"
    public static let url = URL(string: "https://huggingface.co/ggerganov/whisper.cpp/resolve/\(commit)/\(file)")!
    public static let rate = 16_000

    /// The encoder looks at only as much audio as there is, with a wide margin (cut close, whisper repeats itself).
    public static func audioContext(samples: Int) -> Int {
        let frames = Int((Double(samples) / Double(rate) * 50).rounded(.up))
        let wanted = Int(((Double(frames) * 1.25 + 128) / 64).rounded(.up)) * 64
        return min(1500, max(512, wanted))
    }

    /// Audio on stdin, text on stdout: nothing is written to disk.
    public static func arguments(model: String, samples: Int, threads: Int, prompt: String) -> [String] {
        ["-m", model, "-f", "-", "-otxt", "-of", "-", "-np", "-nt", "-l", "en", "-t", String(max(1, threads)), "-bs", "1", "-bo", "1",
         "-nf", "-sns", "-ac", String(audioContext(samples: samples))] + (prompt.isEmpty ? [] : ["--prompt", prompt])
    }

    /// Words to expect: the wake word's name and a few app names.
    public static func prompt(names: [String]) -> String {
        (names.prefix(3).map { "Hey \($0)." } + ["Open VS Code, Chrome, Notepad.", "Scroll down. Next tab.", "React, Vite, npm."]).joined(separator: " ")
    }

    /// 16-bit mono PCM as a WAV, in memory.
    public static func wav(_ pcm: Data) -> Data {
        var d = Data()
        func u32(_ v: Int) { withUnsafeBytes(of: UInt32(v).littleEndian) { d.append(contentsOf: $0) } }
        func u16(_ v: Int) { withUnsafeBytes(of: UInt16(v).littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); u32(36 + pcm.count); d.append(contentsOf: Array("WAVEfmt ".utf8))
        u32(16); u16(1); u16(1); u32(rate); u32(rate * 2); u16(2); u16(16)
        d.append(contentsOf: Array("data".utf8)); u32(pcm.count)
        d.append(pcm)
        return d
    }

    /// whisper's text without its non-speech marks, one line, a sentence heard twice in a row once.
    public static func clean(_ raw: String) -> String {
        let flat = raw.replacingOccurrences(of: #"\[[^\]]*\]|\([^)]*\)|\*[^*]*\*"#, with: " ", options: .regularExpression)
            .split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        var kept: [String] = []
        let re = try! NSRegularExpression(pattern: #"[^.?!]+[.?!]*"#)
        for m in re.matches(in: flat, range: NSRange(flat.startIndex..., in: flat)) {
            guard let r = Range(m.range, in: flat) else { continue }
            let t = flat[r].trimmingCharacters(in: .whitespaces)
            if !t.isEmpty, kept.last?.lowercased() != t.lowercased() { kept.append(t) }
        }
        return kept.joined(separator: " ")
    }

    /// What came after "Hey <name>" when whisper heard the end of it too, the name said again right after it taken off
    /// too ("Maya. Maya, open Notes." → "open Notes."); the same as companion-cross/src/voice-win.js stripWake.
    public static func afterWake(_ text: String, names: [String]) -> String {
        if let m = Wake.matchAny(text, names: names), text.count - m.rest.count <= 40 { return m.rest }
        // "Hey" as whisper may write it: "A Fox", "Pay Fox", "A-Fox" (a short word, then the name).
        let shorter = text.replacingOccurrences(of: #"^(?i)(?:okay|\p{L}{1,3})[\s,.!?-]+"#, with: "", options: .regularExpression)
        let patterns = names.map { "^(?i)" + NSRegularExpression.escapedPattern(for: $0).replacingOccurrences(of: " ", with: "\\s*") + "(?![\\p{L}\\p{N}])[\\s,.!?]*" }
        /// The name at the start of head taken off, once; nil when it is not there.
        func dropName(_ head: String) -> String? {
            for pattern in patterns {
                if let r = head.range(of: pattern, options: .regularExpression) {
                    var rest = head
                    rest.removeSubrange(r)
                    return rest
                }
            }
            return nil
        }
        for head in [text, shorter] {
            guard var rest = dropName(head) else { continue }
            // Every repeat at the start ("Maya, hey Maya, …"), a greeting before it or not.
            while let again = dropName(rest.replacingOccurrences(of: #"^(?i)(?:hey|hi|hay|okay|ok)[\s,.!?-]+"#, with: "", options: .regularExpression)) { rest = again }
            return rest
        }
        return text
    }
}
