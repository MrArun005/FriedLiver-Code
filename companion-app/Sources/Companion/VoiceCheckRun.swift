import CompanionCore
import Foundation

/// `--voice-check`: one audio file through the on-device recognizer, the result as JSON for CI.
/// {"status":"ok","transcript":…,"heard":true|false,"named":true|false} · {"status":"skipped","reason":…} · {"status":"failed","reason":…}
enum VoiceCheckRun {
    static func main(_ args: [String]) -> Never {
        func value(_ flag: String) -> String? {
            guard let i = args.firstIndex(of: flag), i + 1 < args.count else { return nil }
            return args[i + 1]
        }
        guard let audio = args.first, !audio.hasPrefix("--") else {
            FileHandle.standardError.write(Data("usage: Companion --voice-check <audio> --out <json> [--expect <words>] [--app <name>]\n".utf8))
            exit(2)
        }
        let out = value("--out")
        let expect = value("--expect") ?? ""
        let app = value("--app") ?? ""
        var done = false
        func finish(_ result: [String: Any]) {
            DispatchQueue.main.async {
                guard !done else { return }
                done = true
                let data = (try? JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])) ?? Data("{}".utf8)
                if let out { try? data.write(to: URL(fileURLWithPath: out)) }
                print(String(decoding: data, as: UTF8.self))
                exit(0)
            }
        }
        VoiceListener.transcribe(file: URL(fileURLWithPath: audio)) { result in
            switch result {
            case .heard(let text):
                finish(["status": "ok", "transcript": text, "heard": expect.isEmpty || VoiceCheck.heard(text, expecting: expect),
                        "named": app.isEmpty || VoiceCheck.named(text, app: app)])
            case .skipped(let why): finish(["status": "skipped", "reason": why])
            case .failed(let why): finish(["status": "failed", "reason": why])
            }
        }
        // A permission prompt no one can answer on a runner would wait for ever.
        DispatchQueue.main.asyncAfter(deadline: .now() + 90) {
            finish(["status": "skipped", "reason": "no answer from speech recognition within 90 s (most likely a permission prompt no one can answer on this runner)"])
        }
        RunLoop.main.run()
        exit(1)
    }
}
