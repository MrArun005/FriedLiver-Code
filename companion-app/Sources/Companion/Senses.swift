import AppKit
import CompanionCore
import IOKit.ps
import Vision

/// Reads the battery once a minute and says when it has run low.
final class BatteryWatcher {
    var onLine: (String) -> Void = { _ in }
    private var before: Lines.Battery?
    private var timer: Timer?

    func start() {
        check()
        timer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.check() }
        timer?.tolerance = 10
    }

    private func check() {
        guard let now = BatteryWatcher.read() else { return }
        if let line = Lines.battery(before: before, now: now) { onLine(line) }
        before = now
    }

    /// The internal battery's charge and whether it is on mains; nil on a Mac without one.
    static func read() -> Lines.Battery? {
        guard let blob = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let array = IOPSCopyPowerSourcesList(blob)?.takeRetainedValue()
        else { return nil }
        for source in (array as NSArray) as [AnyObject] {
            guard let about = IOPSGetPowerSourceDescription(blob, source)?.takeUnretainedValue() as? [String: Any],
                  let current = about[kIOPSCurrentCapacityKey] as? Int,
                  let most = about[kIOPSMaxCapacityKey] as? Int, most > 0
            else { continue }
            let onBattery = (about[kIOPSPowerSourceStateKey] as? String) == kIOPSBatteryPowerValue
            return Lines.Battery(level: Double(current) / Double(most), charging: !onBattery)
        }
        return nil
    }
}

/// One timer at a time.
final class TimerKeeper {
    private(set) var minutes = 0
    private(set) var endsAt: Date?
    private var timer: Timer?
    var onDone: (Int) -> Void = { _ in }

    var remaining: TimeInterval? {
        endsAt.map { max(0, $0.timeIntervalSinceNow) }
    }

    func start(minutes: Int) {
        cancel()
        self.minutes = minutes
        endsAt = Date().addingTimeInterval(Double(minutes) * 60)
        timer = Timer.scheduledTimer(withTimeInterval: Double(minutes) * 60, repeats: false) { [weak self] _ in
            guard let self else { return }
            self.endsAt = nil
            self.timer = nil
            self.onDone(minutes)
        }
    }

    func cancel() {
        timer?.invalidate()
        timer = nil
        endsAt = nil
    }
}

/// The song in Spotify or Music, asked of the player itself by AppleScript — only while that player is
/// already open, so asking never launches it. macOS asks once whether Companion may control each player.
final class NowPlaying {
    private static let players = [(name: "Spotify", id: "com.spotify.client"), (name: "Music", id: "com.apple.Music")]
    private static let tool = URL(fileURLWithPath: "/usr/bin/osascript")

    private(set) var track: Track?
    private(set) var player: String?
    var onChange: (Track) -> Void = { _ in }
    /// Whether something is playing right now, told when that changes.
    var onState: (Bool) -> Void = { _ in }
    private var wasPlaying = false
    private var timer: Timer?
    private var reading = false
    private var lastLine = ""

    /// Starts asking, every five seconds. Called the first time you open Now Playing, and at launch after that.
    func start() {
        guard timer == nil else { return }
        refresh()
        timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.refresh() }
        timer?.tolerance = 1
    }

    func refresh() {
        guard !reading else { return }
        let open = NowPlaying.players.filter { !NSRunningApplication.runningApplications(withBundleIdentifier: $0.id).isEmpty }
        guard !open.isEmpty else {
            track = nil; player = nil; lastLine = ""
            if wasPlaying { wasPlaying = false; onState(false) }
            return
        }
        reading = true
        DispatchQueue.global(qos: .utility).async { [weak self] in
            var found: (player: String, track: Track)?
            for candidate in open {
                let script = """
                tell application id "\(candidate.id)"
                  if player state is stopped then return ""
                  set t to current track
                  set s to "paused"
                  if player state is playing then set s to "playing"
                  return (name of t) & linefeed & (artist of t) & linefeed & s
                end tell
                """
                guard let output = NowPlaying.run(script), let track = Track(scriptOutput: output) else { continue }
                if found == nil || (track.playing && found?.track.playing == false) { found = (candidate.id, track) }
            }
            DispatchQueue.main.async {
                guard let self else { return }
                self.reading = false
                self.track = found?.track
                self.player = found?.player
                let line = found.flatMap { $0.track.playing ? $0.track.line : nil } ?? ""
                if !line.isEmpty, line != self.lastLine, let track = found?.track { self.onChange(track) }
                self.lastLine = line
                let isPlaying = found?.track.playing == true
                if isPlaying != self.wasPlaying { self.wasPlaying = isPlaying; self.onState(isPlaying) }
            }
        }
    }

    /// "playpause", "next track" or "previous track", sent to the player the song is in.
    func send(_ command: String) {
        guard let player, ["playpause", "next track", "previous track"].contains(command) else { return }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            _ = NowPlaying.run("tell application id \"\(player)\" to \(command)")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self?.refresh() }
        }
    }

    private static func run(_ script: String) -> String? {
        let process = Process()
        let pipe = Pipe()
        process.executableURL = tool
        process.arguments = ["-e", script]
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        do { try process.run() } catch { return nil }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { return nil }
        return String(data: data, encoding: .utf8)
    }
}

/// A region of the screen, picked with the system's own crosshair: as a picture, or as the text in it.
enum ScreenCapture {
    private static let tool = URL(fileURLWithPath: "/usr/sbin/screencapture")

    /// Lets you drag a region and hands back its PNG; nil when you press Escape, or macOS has not been
    /// told Companion may record the screen.
    static func region(_ done: @escaping (Data?) -> Void) {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("companion-\(UUID().uuidString).png")
        let process = Process()
        process.executableURL = tool
        process.arguments = ["-i", "-x", file.path] // pick a region, no shutter sound
        process.terminationHandler = { _ in
            let data = try? Data(contentsOf: file)
            try? FileManager.default.removeItem(at: file)
            DispatchQueue.main.async { done(data) }
        }
        do { try process.run() } catch { done(nil) }
    }

    /// The text in a picture, read on this Mac by the system's own recognizer, line by line.
    static func text(in png: Data, _ done: @escaping (String) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            var lines: [String] = []
            if let image = NSBitmapImageRep(data: png)?.cgImage {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = true
                try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
                lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
            }
            let text = lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            DispatchQueue.main.async { done(text) }
        }
    }
}

/// Reads FriedLiver's feed files (one to each editor window) and tells what in them is news. One way: the
/// Companion speaks up and brings the editor forward; approvals are given in the editor.
final class AgentsWatcher {
    private static let folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".friedliver/companion")
    private static let editorBundleID = "com.friedliver.app"

    private(set) var chats: [AgentChat] = []
    var onNews: (AgentFeed.News) -> Void = { _ in }
    private var seen = false
    private var timer: Timer?

    var waiting: Int { chats.filter { $0.status == "needs-you" }.count }

    func start() {
        check()
        timer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in self?.check() }
        timer?.tolerance = 0.3
    }

    private func check() {
        let files = ((try? FileManager.default.contentsOfDirectory(at: AgentsWatcher.folder, includingPropertiesForKeys: [.fileSizeKey])) ?? [])
            .filter { $0.lastPathComponent.hasPrefix("feed-") && $0.pathExtension == "json" }
            .prefix(20)
        let texts: [String] = files.compactMap { file in
            guard let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 200_000 else { return nil }
            return try? String(contentsOf: file, encoding: .utf8)
        }
        let now = AgentFeed.read(texts: texts) { pid in kill(pid_t(pid), 0) == 0 || errno == EPERM }
        // At the start, a chat already working or done is not news; one already waiting for you is.
        let news = AgentFeed.news(before: seen ? chats : now.filter { $0.status != "needs-you" }, after: now)
        chats = now
        seen = true
        news.forEach(onNews)
    }

    /// Brings the editor forward: that is where an agent is answered.
    static func openEditor() {
        if let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: editorBundleID) {
            NSWorkspace.shared.openApplication(at: app, configuration: NSWorkspace.OpenConfiguration())
        } else if let link = URL(string: "friedliver://open") {
            NSWorkspace.shared.open(link)
        }
    }
}

/// Whether you have been away from the keyboard and pointer for a while.
enum Away {
    static let after: TimeInterval = 180

    static var now: Bool {
        guard let any = CGEventType(rawValue: ~0) else { return false }
        return CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: any) >= after
    }
}
