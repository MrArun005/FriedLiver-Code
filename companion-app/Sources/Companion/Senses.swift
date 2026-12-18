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

    // YouTube and YouTube Music have no app of their own: each is a tab in Chrome, asked by a line of JavaScript.
    private static let chrome = "com.google.Chrome"
    private static let needsJS = "needs-js"
    private static let sites = (youTube: "https://www.youtube.com/", music: "https://music.youtube.com/")
    // No double quotes or backslashes in these: they sit inside an AppleScript string.
    private static let video = "(document.querySelector('video.html5-main-video')||document.querySelector('video'))"
    private static let trackJS = "(function(){var m=navigator.mediaSession.metadata,v=\(NowPlaying.video);if(!m||!v)return '';return [m.title,m.artist,v.paused?'paused':'playing'].join(String.fromCharCode(10))})()"
    private static let commandJS = [
        "playpause": "(function(){var v=\(NowPlaying.video);if(v){if(v.paused){v.play()}else{v.pause()}}})()",
        "next track": "(function(){var b=document.querySelector('ytmusic-player-bar .next-button')||document.querySelector('.ytp-next-button');if(b)b.click()})()",
        // YouTube only has a way back inside a playlist: without one, the video starts over.
        "previous track": "(function(){var b=document.querySelector('ytmusic-player-bar .previous-button')||document.querySelector('.ytp-prev-button');if(b&&b.offsetParent){b.click()}else{var v=\(NowPlaying.video);if(v)v.currentTime=0}})()",
    ]
    /// Clicks the first result once the search page has drawn it; gives up after ten seconds.
    private static let firstResultJS = "(function(){var n=0,i=setInterval(function(){var b=document.querySelector('ytd-video-renderer a#video-title, ytmusic-card-shelf-renderer ytmusic-play-button-renderer, ytmusic-shelf-renderer ytmusic-responsive-list-item-renderer ytmusic-play-button-renderer');if(b){clearInterval(i);b.click()}else if(++n>40){clearInterval(i)}},250)})()"

    /// Asks every YouTube tab what it plays. Answers title, artist, state and the tab's id on four lines: the
    /// tab that is playing, else the one asked last time, else the first with a song. "" when there is none,
    /// and "needs-js" when Chrome's "Allow JavaScript from Apple Events" is off.
    private static func trackScript(last: Int) -> String {
        """
        tell application id "\(chrome)"
          set best to ""
          set refused to false
          repeat with w in windows
            repeat with t in tabs of w
              set u to URL of t
              if u starts with "\(sites.youTube)" or u starts with "\(sites.music)" then
                set r to ""
                try
                  set r to execute t javascript "\(trackJS)"
                on error
                  set refused to true
                end try
                if r is not missing value and r is not "" then
                  set r to r & linefeed & (id of t)
                  if r contains (linefeed & "playing" & linefeed) then return r
                  if best is "" or ((id of t) as text) is "\(last)" then set best to r
                end if
              end if
            end repeat
          end repeat
          if best is "" and refused then return "\(needsJS)"
          return best
        end tell
        """
    }

    /// Runs a line of JavaScript in the tab with this id. Ids are matched as text: they are too large for
    /// AppleScript to compare as whole numbers, and a number written into the script never equals one.
    private static func script(inTab id: Int, _ js: String) -> String {
        """
        tell application id "\(chrome)"
          repeat with w in windows
            repeat with t in tabs of w
              if ((id of t) as text) is "\(id)" then
                execute t javascript "\(js)"
                return
              end if
            end repeat
          end repeat
        end tell
        """
    }

    /// Opens a search in the tab last asked (when it is on that site) or a new one, then plays the first result.
    /// Answers the tab's id, or "needs-js".
    private static func searchScript(url: String, site: String, last: Int) -> String {
        """
        tell application id "\(chrome)"
          set target to missing value
          repeat with w in windows
            repeat with t in tabs of w
              if ((id of t) as text) is "\(last)" and (URL of t) starts with "\(site)" then set target to t
            end repeat
          end repeat
          if target is missing value then
            if (count of windows) is 0 then
              make new window
              set target to active tab of window 1
            else
              set target to make new tab at end of tabs of window 1
            end if
          end if
          set URL of target to "\(url)"
          delay 1
          repeat 40 times
            if loading of target is false then exit repeat
            delay 0.25
          end repeat
          try
            execute target javascript "\(firstResultJS)"
          on error
            return "\(needsJS)"
          end try
          return (id of target) as text
        end tell
        """
    }

    /// Whether YouTube and YouTube Music tabs in Chrome are asked too. Off until you tick it: macOS asks to control Chrome.
    var youTube = false
    /// A YouTube tab is open, but Chrome will not let it be asked.
    private(set) var chromeNeedsJS = false
    /// The tab the song is in.
    private var chromeTab = -1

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
        let askChrome = youTube && !NSRunningApplication.runningApplications(withBundleIdentifier: NowPlaying.chrome).isEmpty
        guard !open.isEmpty || askChrome else {
            track = nil; player = nil; lastLine = ""; chromeNeedsJS = false
            if wasPlaying { wasPlaying = false; onState(false) }
            return
        }
        reading = true
        let lastTab = chromeTab
        DispatchQueue.global(qos: .utility).async { [weak self] in
            var found: (player: String, track: Track)?
            var needsJS = false
            var tab = -1
            if askChrome, let output = NowPlaying.run(NowPlaying.trackScript(last: lastTab))?.trimmingCharacters(in: .whitespacesAndNewlines) {
                needsJS = output == NowPlaying.needsJS
                if let track = Track(scriptOutput: output), let id = output.split(separator: "\n").last.flatMap({ Int($0) }) {
                    found = (NowPlaying.chrome, track)
                    tab = id
                }
            }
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
                self.chromeNeedsJS = needsJS
                if tab != -1 { self.chromeTab = tab }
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
        guard let player, let js = NowPlaying.commandJS[command] else { return }
        let tab = chromeTab
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            _ = NowPlaying.run(player == NowPlaying.chrome ? NowPlaying.script(inTab: tab, js) : "tell application id \"\(player)\" to \(command)")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self?.refresh() }
        }
    }

    /// Searches YouTube (or YouTube Music) for these words and plays the first result. Opens Chrome if it is shut.
    /// `refused` is called when Chrome's "Allow JavaScript from Apple Events" is off.
    func searchAndPlay(_ words: String, music: Bool, refused: @escaping () -> Void) {
        // Letters and digits only pass as they are: nothing typed can end the AppleScript string the address sits in.
        let plain = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
        guard let query = words.addingPercentEncoding(withAllowedCharacters: plain), !query.isEmpty else { return }
        let site = music ? NowPlaying.sites.music : NowPlaying.sites.youTube
        let url = site + (music ? "search?q=" : "results?search_query=") + query
        let last = chromeTab
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let answer = NowPlaying.run(NowPlaying.searchScript(url: url, site: site, last: last))?.trimmingCharacters(in: .whitespacesAndNewlines)
            DispatchQueue.main.async {
                guard let self else { return }
                if answer == NowPlaying.needsJS { self.chromeNeedsJS = true; refused(); return }
                if let id = answer.flatMap({ Int($0) }) { self.chromeTab = id }
                DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.refresh() }
            }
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
