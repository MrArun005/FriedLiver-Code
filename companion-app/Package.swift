// swift-tools-version:5.9
import PackageDescription

// The Companion: a menu-bar app whose character peeks from the bottom of the screen and carries a menu
// (Apple Shortcuts, clipboard history, recent apps). CompanionCore holds everything that needs no window,
// so it is tested without one; the art in Resources/ is copied into the app by scripts/bundle.sh.
let package = Package(
    name: "Companion",
    platforms: [.macOS(.v13)],
    // Maya as her own app (maya-app) speaks with the same voice.
    products: [.library(name: "CompanionCore", targets: ["CompanionCore"])],
    targets: [
        // The small recognizer for "stop" and "wait": what is called of its library (Sources/CSherpa).
        .target(name: "CSherpa"),
        .target(name: "CompanionCore", dependencies: ["CSherpa"]),
        .executableTarget(name: "Companion", dependencies: ["CompanionCore"]),
        .testTarget(name: "CompanionCoreTests", dependencies: ["CompanionCore"]),
    ]
)
