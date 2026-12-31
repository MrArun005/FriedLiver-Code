import Foundation

/// ONNX Runtime (MIT, Microsoft), which runs Maya's model on the Mac: Microsoft's own macOS arm64 release archive from
/// the microsoft/onnxruntime GitHub release v1.32.0, fetched on first use like her other files (MayaFiles), checked by
/// size and SHA-256 before it is opened, and only the library and its licence are taken out of it.
/// Pinned on 2026-12-21: the size and digest are GitHub's for the asset (releases/tags/v1.32.0) and the SHA-256 was
/// worked out again from a download; the library's own SHA-256 from the same archive.
public enum MayaRuntime {
    public static let version = "1.32.0"
    /// The release's source commit (the archive's GIT_COMMIT_ID).
    public static let commit = "fab30a46491a40f5e4c968b80e8a59acbbb91b53"
    public static let archive = MayaFiles.File(name: "onnxruntime-osx-arm64-1.32.0.tgz",
        url: URL(string: "https://github.com/microsoft/onnxruntime/releases/download/v1.32.0/onnxruntime-osx-arm64-1.32.0.tgz")!,
        bytes: 38_721_388, sha256: "8ddca23f532b9d4fbb279ba9b08dab6c0ac94fdc9aec2eb44a1db7049216c043")
    /// The folder every entry of the archive is under.
    public static let top = "onnxruntime-osx-arm64-1.32.0"
    /// The library in the archive: a regular file (lib/libonnxruntime.1.dylib next to it is a link and is not taken),
    /// with only macOS's own libraries as dependencies. Its code signature is the linker's ad-hoc one (no Team ID).
    public static let libraryName = "libonnxruntime.1.32.0.dylib"
    public static let libraryBytes = 47_589_736
    public static let librarySHA256 = "51c5a25a3dfafd74f62f403e6e0dc7881d97c0e627c703a4d9548c5677abc8fd"
    public static let libraryMember = "\(top)/lib/\(libraryName)"
    public static let licenseMember = "\(top)/LICENSE"
    public static let licenseSHA256 = "2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c"

    /// /usr/bin/tar's arguments: only the two named entries, into `into` (a new, empty folder of the Companion's own).
    /// bsdtar keeps what it writes under -C (it refuses ".." and absolute names unless told -P); what it wrote is
    /// checked after all the same (a regular file, inside the folder, the pinned SHA-256) before anything is moved.
    public static func tarArguments(archive: String, into: String) -> [String] {
        ["-x", "-z", "-f", archive, "-C", into, libraryMember, licenseMember]
    }

    /// Whether `path`, made standard, is `root` or under it (no "..", no other folder with the same start).
    public static func isInside(_ path: String, root: String) -> Bool {
        let p = URL(fileURLWithPath: path).standardizedFileURL.path
        let r = URL(fileURLWithPath: root).standardizedFileURL.path
        let base = r.hasSuffix("/") ? r : r + "/"
        return p == r || p.hasPrefix(base)
    }
}

/// Everything Maya downloads on the Mac, in the order fetched, and how far along the whole is.
public enum MayaDownload {
    public static let files: [MayaFiles.File] = [MayaRuntime.archive] + MayaFiles.all
    public static var totalBytes: Int { files.reduce(0) { $0 + $1.bytes } }

    /// Percent of every byte: the files already here (`done`) and `current` bytes of the one downloading. 0…100.
    public static func percent(done: [String], current: Int) -> Int {
        let have = files.filter { done.contains($0.name) }.reduce(0) { $0 + $1.bytes }
        let total = totalBytes
        guard total > 0 else { return 100 }
        return min(100, max(0, Int(Double(have + max(0, current)) / Double(total) * 100)))
    }

    /// "209 MB", for the menu (decimal megabytes).
    public static var sizeLabel: String { "\(Int((Double(totalBytes) / 1_000_000).rounded())) MB" }
}

/// The ONNX Runtime C API as Maya uses it: OrtApi is a struct of function pointers, appended to and never reordered
/// from one version to the next; these are the places of the ones used, counted in include/onnxruntime_c_api.h of the
/// v1.32.0 archive above (struct OrtApi, line 1378; 429 entries). ORT_API_VERSION there is 32 (line 43).
public enum OrtTable {
    public static let apiVersion: UInt32 = 32
    public static let getErrorMessage = 2          // line 1403
    public static let createEnv = 3                // line 1419
    public static let createSession = 7            // line 1473
    public static let run = 9                      // line 1508
    public static let createSessionOptions = 10    // line 1533
    public static let disableCpuMemArena = 19      // line 1626
    public static let setGraphOptimization = 23    // line 1665 (SetSessionGraphOptimizationLevel)
    public static let setIntraOpThreads = 24       // line 1681
    public static let createTensorWithData = 49    // line 1992 (CreateTensorWithDataAsOrtValue)
    public static let getTensorMutableData = 51    // line 2015
    public static let getTensorElementType = 60    // line 2124
    public static let getTensorElementCount = 64   // line 2176 (GetTensorShapeElementCount)
    public static let getTensorTypeAndShape = 65   // line 2189
    public static let createCpuMemoryInfo = 69     // line 2236
    public static let releaseEnv = 92              // line 2532
    public static let releaseStatus = 93           // line 2536
    public static let releaseMemoryInfo = 94       // line 2540
    public static let releaseSession = 95          // line 2544
    public static let releaseValue = 96            // line 2548
    public static let releaseTypeAndShape = 99     // line 2560
    public static let releaseSessionOptions = 100  // line 2564
    public static let all = [getErrorMessage, createEnv, createSession, run, createSessionOptions, disableCpuMemArena,
                             setGraphOptimization, setIntraOpThreads, createTensorWithData, getTensorMutableData,
                             getTensorElementType, getTensorElementCount, getTensorTypeAndShape, createCpuMemoryInfo,
                             releaseEnv, releaseStatus, releaseMemoryInfo, releaseSession, releaseValue,
                             releaseTypeAndShape, releaseSessionOptions]
    /// Entries in OrtApi at v1.32.0.
    public static let count = 429

    /// The C enums' values (same header): ORT_LOGGING_LEVEL_WARNING, ORT_ENABLE_BASIC, OrtArenaAllocator,
    /// OrtMemTypeDefault, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT and _INT64.
    public static let loggingWarning: Int32 = 2
    public static let enableBasic: Int32 = 1
    public static let arenaAllocator: Int32 = 1
    public static let memTypeDefault: Int32 = 0
    public static let float32: Int32 = 1
    public static let int64: Int32 = 7
}

/// The model's inputs for one piece (maya.js sound): input_ids int64 [1, n], style float32 [1, 256], speed float32 [1];
/// its one output is waveform, float32 at 24 kHz.
public enum MayaFeeds {
    public static let inputNames = ["input_ids", "style", "speed"]
    public static let outputName = "waveform"

    public struct Shapes: Equatable {
        public let ids: [Int64]
        public let style: [Int64]
        public let speed: [Int64]
    }

    public static func shapes(ids: [Int64]) -> Shapes {
        Shapes(ids: [1, Int64(ids.count)], style: [1, Int64(MayaFiles.styleWidth)], speed: [1])
    }

    /// Threads for one run: at most 6 (maya.js: all 14 on a 14-thread laptop were slower than 6).
    public static func threads(cores: Int) -> Int32 { Int32(max(1, min(6, cores / 2))) }
}

/// Lets the model go after a quiet spell, as maya.js does (idleMs = 5 minutes): an idle Companion does not hold the
/// few hundred MB the session takes. The next reply opens it again.
public struct MayaIdle {
    public static let seconds: TimeInterval = 5 * 60
    public private(set) var lastUse: Date?
    public private(set) var busy = 0

    public init() {}

    public mutating func begin(_ now: Date) { busy += 1; lastUse = now }
    public mutating func end(_ now: Date) { busy = max(0, busy - 1); lastUse = now }
    /// Forgets the last use (the session was let go).
    public mutating func unloaded() { lastUse = nil }

    /// True when nothing runs and the last use was at least 5 minutes before `now`.
    public func due(_ now: Date) -> Bool {
        guard busy == 0, let lastUse else { return false }
        return now.timeIntervalSince(lastUse) >= MayaIdle.seconds
    }
}

/// When a reply is over: every piece has been made (or failed) and every one scheduled has been played. Fires once;
/// fires with nothing played when nothing could be made, and when the last piece failed after others played.
public struct MayaPlayback {
    public private(set) var playing = 0
    public private(set) var madeAll = false
    public private(set) var fired = false

    public init() {}

    public mutating func scheduled() { playing += 1 }
    /// A scheduled piece finished playing; true when the reply is now over.
    public mutating func played() -> Bool { playing = max(0, playing - 1); return check() }
    /// No more pieces are coming; true when the reply is now over.
    public mutating func finishedMaking() -> Bool { madeAll = true; return check() }

    private mutating func check() -> Bool {
        guard madeAll, playing == 0, !fired else { return false }
        fired = true
        return true
    }
}

/// Which voice speaks: what the person picked, when they picked one; otherwise Maya once her voice is on this Mac and
/// loaded, else the default from before (Jarvis). Raw values of VoiceSpeaker.Choice.
public enum VoiceDefault {
    public static let maya = "maya"
    public static let fallback = "jarvis"
    public static let known: Set<String> = ["jarvis", "arun", "system", "maya"]

    public static func choice(stored: String?, mayaReady: Bool) -> String {
        if let stored, known.contains(stored) { return stored }
        return mayaReady ? maya : fallback
    }
}
