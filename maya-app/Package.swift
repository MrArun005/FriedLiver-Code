// swift-tools-version:5.9
import PackageDescription

// Maya as her own app: this window, and her engine (extensions/friedliver-agents/src/standalone) run by a Node of its
// own beside it. scripts/bundle.sh puts them together.
let package = Package(
    name: "Maya",
    platforms: [.macOS(.v14)],
    targets: [.executableTarget(name: "Maya")]
)
