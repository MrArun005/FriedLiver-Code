// swift-tools-version:5.9
import PackageDescription

// Maya as her own app: this window, and her engine (extensions/friedliver-agents/src/standalone) run by a Node of its
// own beside it. scripts/bundle.sh puts them together.
let package = Package(
    name: "Maya",
    platforms: [.macOS(.v14)],
    // Her voice (MayaSpeaker, OnnxMaya, MayaInstaller: links into companion-app) needs its pronouncer.
    dependencies: [.package(path: "../companion-app")],
    targets: [.executableTarget(name: "Maya", dependencies: [.product(name: "CompanionCore", package: "companion-app")])]
)
