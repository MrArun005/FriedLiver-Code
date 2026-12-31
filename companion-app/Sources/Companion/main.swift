import AppKit

// CI's check of the voice recognizer, without the app: `Companion --voice-check <audio> --out <json>
// [--expect "<words>"]` recognizes the file on this Mac only and writes what it heard (or why it could not).
if let at = CommandLine.arguments.firstIndex(of: "--voice-check") {
    VoiceCheckRun.main(Array(CommandLine.arguments[(at + 1)...]))
}

// CI's check of the wake word: `Companion --wake-check <audio> --name <name> --out <json> [--send]` recognizes the
// file on this Mac only, finds "hey <name>" and the request after it, and with --send gives that to FriedLiver.
if let at = CommandLine.arguments.firstIndex(of: "--wake-check") {
    WakeCheckRun.main(Array(CommandLine.arguments[(at + 1)...]))
}

// CI's check of taking notes: `Companion --notes-check <audio> --out <json> --expect "<words>" --folder <dir>`
// captures what the Mac plays (ScreenCaptureKit) while the file plays, and writes what it heard.
if let at = CommandLine.arguments.firstIndex(of: "--notes-check") {
    NotesCheckRun.main(Array(CommandLine.arguments[(at + 1)...]))
}

// CI's look at the microphone for "stop" and the prompt window's, on a Mac with nobody there.
if let at = CommandLine.arguments.firstIndex(of: "--ears-mic-check") {
    EarsMicCheckRun.main(Array(CommandLine.arguments[at...]))
}

// A menu-bar app: no Dock icon, no main window (LSUIElement in Info.plist says the same to the system).
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
