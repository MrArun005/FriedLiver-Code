import AppKit

// A menu-bar app: no Dock icon, no main window (LSUIElement in Info.plist says the same to the system).
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
