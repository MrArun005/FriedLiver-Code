import Foundation

/// What voice's work waits for: a "wait" the person said, or a voice that may be saying it (`probing`). The same rules as
/// companion-cross/src/main.js probe, probed, waitAsked and voiceReply. What the person asked for only they end.
public struct HeldWork {
    /// Told to wait, from the moment that is sent.
    public private(set) var held = false
    /// Held since then because a voice came, before it is known what it said.
    public private(set) var probing: Date?
    /// When the last "wait" the person asked for was sent.
    public private(set) var waitedAt = Date.distantPast
    /// "Wait" (true) or "go on" (false) was sent and the editor has not answered it.
    public private(set) var unanswered: Bool?
    private var quietGo = false
    private var says: String?

    public enum Told: Equatable {
        /// Told to nobody: a hold nobody asked for in words, or its end.
        case nothing
        /// As the reply says it.
        case asItIs
        case says(String)
    }

    public static let lost = "I lost the connection to FriedLiver while it waited. If it is still open, it asks you there."
    public static let unsureOn = "I can’t tell whether it waits: FriedLiver doesn’t answer. Say “stop” to be sure."
    public static let unsureOff = "I can’t tell whether it goes on: FriedLiver doesn’t answer."

    public init() {}

    /// Somebody may be saying "stop" or "wait". True: a quiet hold is to be sent.
    public mutating func probe(_ now: Date = Date()) -> Bool {
        guard !held else { return false }
        probing = now
        held = true
        return true
    }

    /// It was nothing of the kind. True: a quiet "go" is to be sent.
    public mutating func probed() -> Bool {
        guard probing != nil else { return false }
        probing = nil
        held = false
        quietGo = true
        return true
    }

    /// The person asked for it (or nobody can tell, and it stays held): a hold is to be sent. `says`: instead of "Waiting."
    public mutating func wait(says: String? = nil, _ now: Date = Date()) {
        probing = nil
        quietGo = false
        held = true
        waitedAt = now
        unanswered = true
        self.says = says
    }

    /// The person said "go on": a "go" is to be sent.
    public mutating func go() {
        self = HeldWork()
        unanswered = false
    }

    /// Stopped, or ended with nothing left running.
    public mutating func end() { self = HeldWork() }

    /// Connected to a window whose work waits, or not.
    public mutating func connected(held: Bool, _ now: Date = Date()) {
        self = HeldWork()
        guard held else { return }
        self.held = true
        waitedAt = now
    }

    /// The editor's `held`.
    public mutating func answered(on: Bool, nothing: Bool, quiet: Bool) -> Told {
        // The answer to a noise's hold, or to its end, after the person said "wait".
        if quiet, unanswered == true || (held && probing == nil && !quietGo) { return .nothing }
        let told: Told = quiet || (on ? probing != nil : quietGo || probing != nil || (nothing && says != nil)) ? .nothing : on ? says.map { .says($0) } ?? .asItIs : .asItIs
        if on {
            held = true
            if told != .nothing { (unanswered, says, quietGo) = (nil, nil, false) }
        } else {
            let at = waitedAt
            self = HeldWork()
            waitedAt = at
        }
        return told
    }

    /// Some time after a "wait" or "go on" was sent: what to say when the editor has not answered it.
    public mutating func silence() -> String? {
        guard let on = unanswered else { return nil }
        unanswered = nil
        says = nil
        return on ? HeldWork.unsureOn : HeldWork.unsureOff
    }

    /// The connection broke. What to say when the editor held work: it still does, and asks on its own screen.
    public mutating func broke() -> String? {
        let was = held
        end()
        return was ? HeldWork.lost : nil
    }
}
