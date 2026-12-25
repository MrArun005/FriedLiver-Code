import Foundation

/// FriedLiver behind Maya: what is to be done and said when it ends without having been closed. The same rules as
/// companion-cross/src/behind.js. She never asks for anything again by herself: how much of it was done is not known here.
public struct Behind {
    /// Started again by itself at most this often in `againSeconds`.
    public static let times = 3
    public static let againSeconds: TimeInterval = 600
    /// What was asked and has not ended, as FriedLiver took it.
    private(set) var work: [String] = []
    private var again: [Date] = []

    public init() {}

    /// Whether the FriedLiver at `app` can be started with no window: its Agents extension's package.json says so.
    public static func can(_ app: URL) -> Bool {
        let file = app.appendingPathComponent("Contents/Resources/app/extensions/friedliver-agents/package.json")
        guard let data = try? Data(contentsOf: file), let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return false }
        return o["behindMaya"] as? Bool == true
    }

    public mutating func heard(_ reply: VoiceReply, working: Bool) {
        switch reply {
        case .started(_, let text) where !text.isEmpty: work.append(text)
        case .sent(let text, _) where !text.isEmpty && !work.isEmpty: work.append(text)
        case .done, .stopped, .error: if !working { work = [] }
        default: break
        }
        work = Array(work.suffix(5))
    }

    public enum Ended: Equatable { case crashed, closed, runs }
    /// Closed, it takes its link file away; ended in any other way, that stays behind with nobody there.
    public static func how(alive: Bool, file: Bool) -> Ended { alive ? .runs : file ? .crashed : .closed }

    /// Whether to start it again, and what was under way ("" for nothing).
    public mutating func ended(_ how: Ended, now: Date = Date()) -> (restart: Bool, was: String)? {
        guard how != .runs else { return nil }
        let was = work
        work = []
        guard how == .crashed else { return nil }
        again = again.filter { now.timeIntervalSince($0) < Behind.againSeconds }
        let first = was.first.map { $0.count > 60 ? String($0.prefix(57)).trimmingCharacters(in: .whitespaces) + "…" : $0 }
        let told = first.map { " You had asked: “\($0)”\(was.count > 1 ? " and \(was.count - 1) more" : ""). I don’t know how much of it was done, and I did not start it again." } ?? ""
        guard again.count < Behind.times else { return (false, told) }
        again.append(now)
        return (true, told)
    }

    /// `restarted`: whether it runs again; nil when she leaves it closed.
    public static func line(restarted: Bool?, was: String) -> String {
        switch restarted {
        case true?: return "FriedLiver stopped unexpectedly. It runs again.\(was)"
        case false?: return "FriedLiver stopped unexpectedly and did not start again: open it yourself.\(was)"
        case nil: return "FriedLiver stopped again. It keeps stopping, so I leave it closed until you ask for something.\(was)"
        }
    }
}
