import Foundation

/// How readily the wake word counts (Wake Word › Sensitivity), as the recognizer's confidence it must reach.
///
/// Apple's recognizer gives a confidence (0–1) per word only on its final result; partial results carry none. So
/// High takes the first partial result that holds "Hey <name>" (as the Companion always did), Normal two partial
/// results in a row that hold it (one stray word does not wake it), and Low only a final result whose words reach
/// 0.75 on average (a breath or two later, after the speaker stops). A final result is also held to the threshold in
/// Normal (0.45). The same names and thresholds as companion-cross on Windows, where they set the recognizer's.
public enum WakeSensitivity: String, CaseIterable {
    case low, normal, high

    public static let `default`: WakeSensitivity = .normal

    /// The kept setting, or Normal for anything else.
    public init(stored: String?) { self = WakeSensitivity(rawValue: stored ?? "") ?? .default }

    /// The confidence a final result's words must reach on average.
    public var threshold: Float {
        switch self {
        case .low: return 0.75
        case .normal: return 0.45
        case .high: return 0
        }
    }

    /// Partial results in a row that must hold the wake word; nil: wait for the final result.
    public var partialsNeeded: Int? {
        switch self {
        case .low: return nil
        case .normal: return 2
        case .high: return 1
        }
    }

    public var title: String {
        switch self {
        case .low: return "Low (fewer false wakes)"
        case .normal: return "Normal"
        case .high: return "High (wakes most readily)"
        }
    }
}

/// Decides, result by result, whether what the recognizer heard wakes the Companion at the chosen sensitivity.
public struct WakeGate {
    public let sensitivity: WakeSensitivity
    private var inARow = 0

    public init(_ sensitivity: WakeSensitivity) { self.sensitivity = sensitivity }

    /// `matched`: the result holds "Hey <name>" (Wake.match). `confidences`: its words' (all 0 on a partial result).
    public mutating func heard(matched: Bool, isFinal: Bool, confidences: [Float]) -> Bool {
        guard matched else {
            inARow = 0
            return false
        }
        if isFinal {
            let mean = confidences.isEmpty ? 0 : confidences.reduce(0, +) / Float(confidences.count)
            return mean >= sensitivity.threshold
        }
        inARow += 1
        guard let needed = sensitivity.partialsNeeded else { return false }
        return inARow >= needed
    }
}

/// What the menu-bar icon says about the wake word: always visible, so the person can see whether it listens.
public enum WakeIndicator: Equatable {
    case off, listening, muted, paused

    /// Off unless the wake word is on; muted wins over the rest; paused while the microphone is busy (a request, notes).
    public static func state(on: Bool, muted: Bool, listening: Bool) -> WakeIndicator {
        guard on else { return .off }
        if muted { return .muted }
        return listening ? .listening : .paused
    }

    /// The SF Symbol and the words for VoiceOver and the tooltip.
    public func symbol(phrase: String) -> (name: String, words: String) {
        switch self {
        case .off: return ("figure.wave", "Companion")
        case .listening: return ("waveform.circle.fill", "Listening for “\(phrase)”. ⌃⌥M mutes it.")
        case .muted: return ("mic.slash.circle.fill", "Wake word muted: not listening. ⌃⌥M listens again.")
        case .paused: return ("waveform.circle", "Wake word on, waiting while the microphone is busy.")
        }
    }
}
