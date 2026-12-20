import CompanionCore
import Foundation

/// `--wake-check <audio> [--name <name>] [--agents <a,b>] --out <json> [--expect <words>] [--send]`: CI's check of the
/// wake word. `--agents`: the editor's named agents, whose names wake it too; `to` says which one was heard. The
/// file is recognized on this Mac only (VoiceListener.transcribe, as `--voice-check`), "hey <name>" must be in it,
/// and what follows is the request. With `--send` that request goes to the FriedLiver window listening for voice,
/// over the same link the Companion uses (VoiceLinkClient), as a finished utterance; the editor's answer is kept.
/// {"status":"ok","transcript":…,"wake":true|false,"request":…,"heard":true|false,"reply":…} · skipped · failed
enum WakeCheckRun {
    static func main(_ args: [String]) -> Never {
        func value(_ flag: String) -> String? {
            guard let i = args.firstIndex(of: flag), i + 1 < args.count else { return nil }
            return args[i + 1]
        }
        guard let audio = args.first, !audio.hasPrefix("--") else {
            FileHandle.standardError.write(Data("usage: Companion --wake-check <audio> --name <name> --out <json> [--expect <words>] [--send]\n".utf8))
            exit(2)
        }
        let out = value("--out")
        // The name given, else what the Companion answers to: Maya while only she shows (Only Maya), else the chosen
        // character's name, unless the person named it.
        let defaults = UserDefaults.standard
        let follow = Orb.followName(onlyMaya: Orb.onlyMaya(saved: defaults.object(forKey: "onlyMaya") as? Bool), character: CharacterChoice(saved: defaults.string(forKey: "character")).displayName)
        let name = value("--name").map { Wake.cleanName($0) }
            ?? Wake.effectiveName(override: defaults.string(forKey: "wakeName"), character: follow)
        let agents = (value("--agents") ?? "").split(separator: ",").map { String($0).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        let expect = value("--expect") ?? ""
        let send = args.contains("--send")
        var done = false
        func finish(_ result: [String: Any]) {
            DispatchQueue.main.async {
                guard !done else { return }
                done = true
                var all = result
                all["name"] = name
                let data = (try? JSONSerialization.data(withJSONObject: all, options: [.sortedKeys])) ?? Data("{}".utf8)
                if let out { try? data.write(to: URL(fileURLWithPath: out)) }
                print(String(decoding: data, as: UTF8.self))
                exit(0)
            }
        }
        let link = VoiceLinkClient()
        VoiceListener.transcribe(file: URL(fileURLWithPath: audio)) { result in
            DispatchQueue.main.async {
                switch result {
                case .heard(let text):
                    let heard = Wake.matchAny(text, names: [name] + agents)
                    let request = heard?.rest
                    let to = heard.flatMap { $0.name == name ? nil : $0.name }
                    var base: [String: Any] = ["status": "ok", "transcript": text, "wake": request != nil, "request": request ?? "",
                                               "heard": expect.isEmpty || VoiceCheck.heard(request ?? "", expecting: expect), "to": to ?? ""]
                    guard send, let words = request, !words.isEmpty else { return finish(base) }
                    guard link.connect() else {
                        base["reply"] = "no FriedLiver window listens for voice"
                        return finish(base)
                    }
                    link.onReply = { reply in
                        switch reply {
                        case .ready: return
                        case .started(let agent, let said): base["reply"] = "started"; base["agent"] = agent; base["said"] = said
                        case .sent(let said, let into): base["reply"] = "sent"; base["into"] = into; base["said"] = said
                        case .said(let agent, let said): base["reply"] = "said"; base["agent"] = agent; base["said"] = said
                        case .error(let message): base["reply"] = "error"; base["message"] = message
                        default: base["reply"] = "other"
                        }
                        finish(base)
                    }
                    // One utterance, finished: as the Companion sends it when the person stops talking.
                    link.send(VoiceWire.ended(utterance: "wake-\(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(16))", seq: 0, text: words, to: to))
                    DispatchQueue.main.asyncAfter(deadline: .now() + 20) {
                        base["reply"] = "no answer from FriedLiver within 20 s"
                        finish(base)
                    }
                case .skipped(let why): finish(["status": "skipped", "reason": why])
                case .failed(let why): finish(["status": "failed", "reason": why])
                }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 90) {
            finish(["status": "skipped", "reason": "no answer from speech recognition within 90 s (most likely a permission prompt no one can answer on this runner)"])
        }
        RunLoop.main.run()
        exit(1)
    }
}
