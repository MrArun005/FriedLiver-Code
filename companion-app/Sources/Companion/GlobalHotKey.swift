import AppKit
import Carbon.HIToolbox

/// A system-wide key that works whatever app is in front, through Carbon's hot-key API. Unlike watching
/// every key press, this needs no Accessibility permission: the system tells us only when this one is hit,
/// and, for a key that is held (hold to talk), when it is let go.
final class GlobalHotKey {
    private var ref: EventHotKeyRef?
    private let id: UInt32
    private let action: () -> Void
    private let release: (() -> Void)?

    private static var registry: [UInt32: GlobalHotKey] = [:]
    private static var handlerInstalled = false
    private static var nextID: UInt32 = 1

    /// `keyCode` and `modifiers` are Carbon's (e.g. `kVK_Space`, `cmdKey | shiftKey`). nil if the key is taken.
    /// `release` runs when the key is let go.
    init?(keyCode: UInt32, modifiers: UInt32, action: @escaping () -> Void, release: (() -> Void)? = nil) {
        id = GlobalHotKey.nextID
        GlobalHotKey.nextID += 1
        self.action = action
        self.release = release
        GlobalHotKey.installHandler()
        let hotKeyID = EventHotKeyID(signature: OSType(0x464C_4352), id: id) // 'FLCR'
        var ref: EventHotKeyRef?
        guard RegisterEventHotKey(keyCode, modifiers, hotKeyID, GetEventDispatcherTarget(), 0, &ref) == noErr, let ref else { return nil }
        self.ref = ref
        GlobalHotKey.registry[id] = self
    }

    deinit {
        if let ref { UnregisterEventHotKey(ref) }
        GlobalHotKey.registry[id] = nil
    }

    /// One handler for every hot key, pressed and let go; it looks up which one and runs its action on the main thread.
    private static func installHandler() {
        guard !handlerInstalled else { return }
        handlerInstalled = true
        var specs = [
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased)),
        ]
        InstallEventHandler(GetEventDispatcherTarget(), { _, event, _ -> OSStatus in
            guard let event else { return noErr }
            var pressed = EventHotKeyID()
            GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &pressed)
            let released = GetEventKind(event) == UInt32(kEventHotKeyReleased)
            if let hotKey = GlobalHotKey.registry[pressed.id] {
                DispatchQueue.main.async { if released { hotKey.release?() } else { hotKey.action() } }
            }
            return noErr
        }, ItemCount(specs.count), &specs, nil, nil)
    }
}
