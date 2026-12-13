import AppKit
import CompanionCore
import CryptoKit

/// Updates from this repository's GitHub releases. A newer "companion-v…" release is offered; on Install the
/// zip is downloaded from GitHub only and its SHA-256 must be the one GitHub recorded for the asset. A copy
/// signed with a real certificate also checks the new app is signed by that same certificate; an ad-hoc copy
/// (run from source, or built without one) trusts the checksum alone. Then a small script swaps the two once
/// this copy has quit, and opens the new one. A failure at any step leaves the running app as it is.
final class Updater {
    private(set) var available: ReleaseInfo?
    private(set) var status: String?
    let current: Version
    /// An update is downloading: for a progress line while it does.
    var onWorking: (Bool) -> Void = { _ in }
    private var timer: Timer?
    private var working = false { didSet { if working != oldValue { onWorking(working) } } }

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
        // It must be able to put the new app where this one lives.
        guard FileManager.default.isWritableFile(atPath: Bundle.main.bundleURL.deletingLastPathComponent().path) else {
            NSWorkspace.shared.open(release.page)
            status = "Opened the release page: can't replace the app here"
            return
        }
        // How this copy is signed decides what an update must satisfy. Fail closed: if we cannot read the
        // signature at all (unsigned, or codesign failed/unparseable), we do not self-install — only a copy
        // confirmed ad-hoc skips the certificate match, and then GitHub's SHA-256 (verified below) is its guarantee.
        let requirement: String?
        switch Updater.signing() {
        case .certificate(let r): requirement = r
        case .adHoc: requirement = nil
        case .unverifiable:
            NSWorkspace.shared.open(release.page)
            status = "Opened the release page: this copy can't check an update"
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
    /// `requirement` nil means an ad-hoc copy: the SHA-256 match is the whole guarantee.
    private static func prepare(file: URL?, response: URLResponse?, release: ReleaseInfo, requirement: String?) -> Result<URL, Problem> {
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
        // When this copy carries a real certificate, the new app must carry the same one. (The SHA-256 above
        // already proves the download is byte-for-byte what GitHub recorded, which is all an ad-hoc copy has.)
        if let requirement {
            guard run("/usr/bin/codesign", ["--verify", "--deep", "--strict", "-R=\(requirement)", newApp.path]).status == 0 else {
                return .failure(Problem(message: "the new app is not signed by the same certificate as this one"))
            }
        }
        return .success(newApp)
    }

    /// How the running copy is signed, which decides what an update has to satisfy.
    private enum Signing {
        case certificate(String) // signed by a real certificate: the update must carry the same one
        case adHoc                // a one-build signature: no certificate to match, SHA-256 is the guarantee
        case unverifiable         // unsigned, or the signature could not be read: do not self-install
    }

    private static func signing() -> Signing {
        guard let requirement = ownRequirement() else { return .unverifiable } // unsigned, or codesign failed
        if UpdateCheck.canVerify(requirement: requirement) { return .certificate(requirement) }
        if requirement.lowercased().contains("cdhash") { return .adHoc } // confirmed one-build (ad-hoc) signature
        return .unverifiable // a requirement we don't recognise: don't guess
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
