import AVFoundation
import CompanionCore
import Foundation
import Speech

/// `--ears-mic-check --out <json>`: CI's look at what a real Mac without a person gives. The microphone for "stop" is
/// opened as the app opens it: whether it opens, whether macOS takes the Mac's own sound out of it, how much sound comes.
/// Then the prompt window's microphone (SpeechListener): `local` when the Mac recognizes speech itself, else what it says
/// instead of listening. Never Apple's servers either way.
enum EarsMicCheckRun {
    static func main(_ args: [String]) -> Never {
        let out = args.firstIndex(of: "--out").flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }
        var result: [String: Any] = ["devices": AVCaptureDevice.DiscoverySession(deviceTypes: [.builtInMicrophone, .externalUnknown], mediaType: .audio, position: .unspecified).devices.map(\.localizedName),
                                     "microphoneAllowed": AVCaptureDevice.authorizationStatus(for: .audio) == .authorized,
                                     "onDeviceModel": SFSpeechRecognizer()?.supportsOnDeviceRecognition ?? false]
        func finish() -> Never {
            let data = (try? JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])) ?? Data("{}".utf8)
            if let out { try? data.write(to: URL(fileURLWithPath: out)) }
            print(String(decoding: data, as: UTF8.self))
            exit(0)
        }
        let ears = ControlListener()
        ears.onEvent = { if case .failed(let why) = $0 { result["earsProblem"] = why } }
        let prompt = SpeechListener()
        ears.prepare { why in
            if let why { result["smallRecognizer"] = why } else { result["smallRecognizer"] = "ready" }
            ears.open()
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                result["earsOpen"] = ears.isOpen
                result["echoCancelled"] = ears.echoCancelled
                result["samplesPerSecond"] = ears.samplesHeard / 3
                ears.close()
                prompt.start(onText: { _ in }, onFinish: { _ in }, onError: { result["promptWindow"] = $0 })
                DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                    if prompt.isListening { result["promptWindow"] = "local: listens, on this Mac only" }
                    prompt.stop()
                    finish()
                }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 40) {
            result["timedOut"] = true
            finish()
        }
        RunLoop.main.run()
        exit(1)
    }
}
