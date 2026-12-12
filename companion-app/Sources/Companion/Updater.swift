import AppKit
import CompanionCore
import CryptoKit

/// Updates from this repository's GitHub releases. A newer "companion-v…" release is offered; on Install the
/// zip is downloaded from GitHub only, its SHA-256 must be the one GitHub recorded for the asset, and the app
/// inside must be signed by the same certificate as the copy that is running. Then a small script swaps the
/// two once this copy has quit, and opens the new one. A failure at any step leaves the running app as it is.
final class Updater {
    private(set) var available: ReleaseInfo?
    private(set) var status: String?
    let current: Version
    private var timer: Timer?
    private var working = false

    init() {
        let text = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        current = text.flatMap { Version($0) } ?? Version("0")!
    }

    func start() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in self?.check(userAsked: false) }
        timer = Timer.scheduledTimer(withTimeInterval: 6 * 60 * 60, repeats: true) { [weak self] _ in self?.check(userAsked: false) }
    }

    func check(userAsked: Bool) {
        var request = URLRequest(url: UpdateCheck.releasesAPI, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        if userAsked { status = "Checking…" }
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                guard let data, (response as? HTTPURLResponse)?.statusCode == 200 else {
                    if userAsked { self.status = "Couldn't reach GitHub to check" }
                    return
                }
                self.available = UpdateCheck.newest(in: data, newerThan: self.current)
                self.status = self.available == nil ? "Version \(self.current) is the newest" : nil
            }
        }.resume()
    }

    func install() {
        guard let release = available, !working else { return }
        // A copy with a one-build signature (run from source, or built without the certificate) has nothing
        // to check the download against: it shows the release page and you replace the app yourself.
        guard let requirement = Updater.ownRequirement(), UpdateCheck.canVerify(requirement: requirement),
              FileManager.default.isWritableFile(atPath: Bundle.main.bundleURL.deletingLastPathComponent().path) else {
            NSWorkspace.shared.open(release.page)
            status = "Opened the release page: this copy can't update itself"
            return
        }
        working = true
        status = "Downloading \(release.version)…"
        URLSession.shared.downloadTask(with: release.download) { [weak self] file, response, _ in
            let result = Updater.prepare(file: file, response: response, release: release, requirement: requirement)
            DispatchQueue.main.async {
                guard let self else { return }
                self.working = false
                switch result {
                case .failure(let problem):
                    self.status = "Update not installed: \(problem.message)"
                case .success(let newApp):
                    self.status = "Restarting…"
                    Updater.swapAndReopen(newApp: newApp)
                    NSApp.terminate(nil)
                }
            }
        }.resume()
    }

    struct Problem: Error {
        let message: String
    }

    /// Checks the download and unpacks it. Returns the new app, in a private temporary folder.
    private static func prepare(file: URL?, response: URLResponse?, release: ReleaseInfo, requirement: String) -> Result<URL, Problem> {
        guard let file, (response as? HTTPURLResponse)?.statusCode == 200, let data = try? Data(contentsOf: file) else {
            return .failure(Problem(message: "the download failed"))
        }
        let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        guard digest == release.sha256 else { return .failure(Problem(message: "the download does not match the release's checksum")) }

        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("companion-update-\(UUID().uuidString)", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            let zip = folder.appendingPathComponent(UpdateCheck.assetName)
            try data.write(to: zip)
            guard run("/usr/bin/ditto", ["-x", "-k", zip.path, folder.path]).status == 0 else { return .failure(Problem(message: "the download could not be unpacked")) }
        } catch {
            return .failure(Problem(message: "no room to unpack the download"))
        }
        let newApp = folder.appendingPathComponent("Companion.app", isDirectory: true)
        guard FileManager.default.fileExists(atPath: newApp.appendingPathComponent("Contents/MacOS/Companion").path) else {
            return .failure(Problem(message: "the download holds no Companion app"))
        }
        // Whole and untampered, and signed by the certificate this copy is signed by.
        guard run("/usr/bin/codesign", ["--verify", "--deep", "--strict", "-R=\(requirement)", newApp.path]).status == 0 else {
            return .failure(Problem(message: "the new app is not signed by the same certificate as this one"))
        }
        return .success(newApp)
    }

    /// This copy's designated requirement, as `codesign -d -r-` prints it.
    private static func ownRequirement() -> String? {
        let result = run("/usr/bin/codesign", ["-d", "-r-", Bundle.main.bundlePath])
        guard result.status == 0 else { return nil }
        return UpdateCheck.requirement(fromCodesignOutput: result.output)
    }

    /// Waits for this copy to quit, puts the new app where it was (keeping the old one until the new is in
    /// place, and putting it back if the move fails), then opens it. Paths go in as arguments, never as text
    /// of the script.
    private static func swapAndReopen(newApp: URL) {
        let script = """
        pid="$1"; new="$2"; old="$3"
        n=0; while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 100 ]; do sleep 0.2; n=$((n+1)); done
        rm -rf "$old.previous"
        if mv "$old" "$old.previous" && mv "$new" "$old"; then rm -rf "$old.previous"; else [ -d "$old.previous" ] && mv "$old.previous" "$old"; fi
        rm -rf "$(dirname "$new")"
        /usr/bin/open "$old"
        """
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/sh")
        process.arguments = ["-c", script, "companion-update", String(ProcessInfo.processInfo.processIdentifier), newApp.path, Bundle.main.bundlePath]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try? process.run()
    }

    private static func run(_ tool: String, _ arguments: [String]) -> (status: Int32, output: String) {
        let process = Process()
        let pipe = Pipe()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = arguments
        process.standardOutput = pipe
        process.standardError = pipe
        do { try process.run() } catch { return (-1, "") }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return (process.terminationStatus, String(data: data, encoding: .utf8) ?? "")
    }
}
