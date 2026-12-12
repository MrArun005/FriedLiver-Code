import Foundation

/// "0.2.0", from an Info.plist or a release tag ("companion-v0.2.0").
public struct Version: Comparable, Equatable, CustomStringConvertible {
    public let parts: [Int]

    public init?(_ text: String) {
        var t = text.trimmingCharacters(in: .whitespaces)
        if t.hasPrefix(UpdateCheck.tagPrefix) { t.removeFirst(UpdateCheck.tagPrefix.count) }
        else if t.hasPrefix("v") { t.removeFirst() }
        let pieces = t.split(separator: ".", omittingEmptySubsequences: false)
        guard (1...4).contains(pieces.count) else { return nil }
        var numbers: [Int] = []
        for piece in pieces {
            guard !piece.isEmpty, piece.count <= 6, piece.allSatisfy(\.isASCII), piece.allSatisfy(\.isNumber), let n = Int(piece) else { return nil }
            numbers.append(n)
        }
        parts = numbers
    }

    public static func < (a: Version, b: Version) -> Bool {
        for i in 0..<max(a.parts.count, b.parts.count) {
            let x = i < a.parts.count ? a.parts[i] : 0
            let y = i < b.parts.count ? b.parts[i] : 0
            if x != y { return x < y }
        }
        return false
    }

    public static func == (a: Version, b: Version) -> Bool { !(a < b) && !(b < a) }

    public var description: String { parts.map(String.init).joined(separator: ".") }
}

public struct ReleaseInfo: Equatable {
    public let version: Version
    public let tag: String
    public let download: URL
    /// The asset's SHA-256, lowercase hex, as GitHub recorded it at upload. A download that differs is refused.
    public let sha256: String
    public let page: URL
}

public enum UpdateCheck {
    /// The Companion's releases carry this prefix; the editor's (v1.142.0-17) are not the Companion's.
    public static let tagPrefix = "companion-v"
    public static let assetName = "Companion-macos.zip"
    public static let repository = "MrArun005/FriedLiver-Code"
    public static var releasesAPI: URL { URL(string: "https://api.github.com/repos/\(repository)/releases?per_page=30")! }

    /// The newest published Companion release in GitHub's "list releases" JSON that is newer than `current`
    /// and has the app with a checksum. Drafts and pre-releases are passed over.
    public static func newest(in json: Data, newerThan current: Version) -> ReleaseInfo? {
        guard let list = try? JSONSerialization.jsonObject(with: json) as? [[String: Any]] else { return nil }
        var best: ReleaseInfo?
        for release in list {
            guard let tag = release["tag_name"] as? String, tag.hasPrefix(tagPrefix),
                  release["draft"] as? Bool != true, release["prerelease"] as? Bool != true,
                  let version = Version(tag), version > current,
                  let pageText = release["html_url"] as? String, let page = URL(string: pageText), allowed(page, under: "/\(repository)/releases/"),
                  let assets = release["assets"] as? [[String: Any]],
                  let asset = assets.first(where: { $0["name"] as? String == assetName }),
                  let urlText = asset["browser_download_url"] as? String, let url = URL(string: urlText),
                  allowed(url, under: "/\(repository)/releases/download/\(tag)/"),
                  let digest = asset["digest"] as? String, let sha = sha256(fromDigest: digest)
            else { continue }
            if best == nil || version > best!.version {
                best = ReleaseInfo(version: version, tag: tag, download: url, sha256: sha, page: page)
            }
        }
        return best
    }

    /// https on github.com, under this repository's own path: nothing else is ever downloaded or opened.
    public static func allowed(_ url: URL, under path: String) -> Bool {
        url.scheme == "https" && url.host == "github.com" && url.user == nil && url.path.hasPrefix(path) && !url.path.contains("..")
    }

    /// "sha256:<64 hex>" → the hex, lowercased; anything else → nil.
    public static func sha256(fromDigest digest: String) -> String? {
        let prefix = "sha256:"
        guard digest.hasPrefix(prefix) else { return nil }
        let hex = digest.dropFirst(prefix.count).lowercased()
        guard hex.count == 64, hex.allSatisfy({ $0.isHexDigit }) else { return nil }
        return hex
    }

    /// A signature made for this one build (ad hoc) names its own hash, so no later build can match it:
    /// such a copy cannot check an update and is sent to the release page instead.
    public static func canVerify(requirement: String) -> Bool {
        let r = requirement.lowercased()
        return !r.isEmpty && !r.contains("cdhash") && r.contains("certificate")
    }

    /// The requirement itself from `codesign -d -r-` ("designated => identifier … and certificate …").
    public static func requirement(fromCodesignOutput output: String) -> String? {
        for line in output.split(whereSeparator: \.isNewline) {
            if let range = line.range(of: "designated => ") { return String(line[range.upperBound...]).trimmingCharacters(in: .whitespaces) }
        }
        return nil
    }
}
