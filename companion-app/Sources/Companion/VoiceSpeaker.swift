import AVFoundation
import CompanionCore
import Foundation

/// Speaks Apple Intelligence replies aloud, supporting Personal Voices and clean system voices.
final class VoiceSpeaker: NSObject, AVSpeechSynthesizerDelegate {
    enum Choice: String {
        case jarvis
        case arun
        case system
        /// Maya's own voice, the same as on Windows and Linux; the Mac's voice speaks until she is ready on this Mac.
        case maya
    }

    private let synthesizer = AVSpeechSynthesizer()
    private var finishCallback: (() -> Void)?
    let maya = MayaSpeaker()

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    var enabled: Bool {
        get { UserDefaults.standard.object(forKey: "speakReplies") as? Bool ?? true }
        set {
            UserDefaults.standard.set(newValue, forKey: "speakReplies")
            if !newValue { stop() }
        }
    }

    var continuousVoice: Bool {
        get { UserDefaults.standard.object(forKey: "continuousVoice") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "continuousVoice") }
    }

    /// What the person picked in Voice; with nothing picked, Maya once her own voice is loaded on this Mac, else Jarvis
    /// (VoiceDefault). Only a pick in the menu stores a choice.
    var choice: Choice {
        get { Choice(rawValue: VoiceDefault.choice(stored: UserDefaults.standard.string(forKey: "voiceChoice"), mayaReady: maya.ready)) ?? .jarvis }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: "voiceChoice") }
    }

    func stop() {
        finishCallback = nil
        maya.stop()
        if synthesizer.isSpeaking {
            synthesizer.stopSpeaking(at: .immediate)
        }
    }

    func speak(_ text: String, onFinish: (() -> Void)? = nil) {
        guard enabled else {
            if let onFinish { DispatchQueue.main.async(execute: onFinish) }
            return
        }
        let cleaned = refineForSpeech(text)
        guard !cleaned.isEmpty else {
            if let onFinish { DispatchQueue.main.async(execute: onFinish) }
            return
        }

        if choice == .maya {
            stop()
            if maya.speak(cleaned, onFinish: onFinish) { return }
        }
        if #available(macOS 14.0, *), choice != .system, choice != .maya {
            let status = AVSpeechSynthesizer.personalVoiceAuthorizationStatus
            if status == .notDetermined {
                AVSpeechSynthesizer.requestPersonalVoiceAuthorization { [weak self] _ in
                    DispatchQueue.main.async { self?.enqueueUtterance(cleaned, onFinish: onFinish) }
                }
                return
            }
        }
        enqueueUtterance(cleaned, onFinish: onFinish)
    }

    private func enqueueUtterance(_ text: String, onFinish: (() -> Void)? = nil) {
        stop()
        finishCallback = onFinish
        let utterance = AVSpeechUtterance(string: text)
        // Keep pitchMultiplier at 1.0 and default rate to avoid neural vocoder warble on Personal Voices.
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        utterance.pitchMultiplier = 1.0
        utterance.volume = 1.0

        if choice == .system || choice == .maya {
            // Prefer an enhanced British/English system voice (e.g. Daniel) if installed, else system default.
            let all = AVSpeechSynthesisVoice.speechVoices()
            utterance.voice = all.first(where: { $0.name == "Daniel" && $0.quality == .enhanced })
                ?? all.first(where: { $0.name == "Daniel" })
                ?? AVSpeechSynthesisVoice(language: nil)
        } else if #available(macOS 14.0, *),
                  AVSpeechSynthesizer.personalVoiceAuthorizationStatus == .authorized {
            let personalVoices = AVSpeechSynthesisVoice.speechVoices().filter {
                $0.voiceTraits.contains(.isPersonalVoice)
            }
            let target = choice == .jarvis ? "jarvis" : "arun"
            if let picked = personalVoices.first(where: { $0.name.localizedCaseInsensitiveContains(target) }) ?? personalVoices.first {
                utterance.voice = picked
            }
        }
        synthesizer.speak(utterance)
    }

    /// Cleans markdown, symbols, and long paths so speech sounds natural.
    private func refineForSpeech(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        for token in ["**", "__", "`", "###", "##", "#"] {
            s = s.replacingOccurrences(of: token, with: "")
        }
        s = s.replacingOccurrences(of: "…", with: ".")
        s = s.replacingOccurrences(of: "\n", with: ". ")
        while s.contains("  ") {
            s = s.replacingOccurrences(of: "  ", with: " ")
        }
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let cb = finishCallback
        finishCallback = nil
        if let cb { DispatchQueue.main.async(execute: cb) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        finishCallback = nil
    }
}
