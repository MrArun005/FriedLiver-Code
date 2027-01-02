import SwiftUI

// The approved clean design's values (extensions/friedliver-theme/palette.json): quiet neutrals, one primary, and one
// colour that only ever means "this needs you". Four text sizes, and spaces in steps of eight.

private func tone(_ dark: UInt32, _ light: UInt32, _ alpha: CGFloat = 1) -> Color {
    Color(nsColor: NSColor(name: nil) { look in
        let hex = look.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? dark : light
        return NSColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: alpha)
    })
}

enum Tone {
    static let ground = tone(0x161617, 0xffffff, 0.86)
    static let raised = tone(0xffffff, 0x18181a, 0.06)
    static let pressed = tone(0xffffff, 0x18181a, 0.11)
    static let line = tone(0xffffff, 0x18181a, 0.09)
    static let text = tone(0xededef, 0x18181a)
    static let soft = tone(0xc9c9cf, 0x333338)
    static let muted = tone(0xa9a9af, 0x55555b)
    static let primary = tone(0xf2f2f3, 0x18181a)
    static let onPrimary = tone(0x111112, 0xffffff)
    static let ok = tone(0x6cc18b, 0x1a7a43)
    static let bad = tone(0xe58080, 0xb93838)
    static let needsYou = tone(0xf09a5c, 0xb3591a)
}

enum Size {
    static let small: CGFloat = 11
    static let body: CGFloat = 13
    static let lead: CGFloat = 15
    static let title: CGFloat = 20
    static let width: CGFloat = 640
    static let corner: CGFloat = 20
}

extension View {
    func say(_ size: CGFloat, _ weight: Font.Weight = .regular, _ color: Color = Tone.text) -> some View {
        font(.system(size: size, weight: weight)).foregroundStyle(color)
    }
}

/// What is behind the window, blurred.
struct Blur: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let v = NSVisualEffectView()
        v.material = .hudWindow
        v.blendingMode = .behindWindow
        v.state = .active
        return v
    }

    func updateNSView(_ view: NSVisualEffectView, context: Context) {}
}

struct FilledButton: ButtonStyle {
    var fill = Tone.primary
    var ink = Tone.onPrimary
    @Environment(\.isEnabled) private var on
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .say(Size.body, .medium, ink)
            .padding(.horizontal, 16)
            .frame(height: 32)
            .background(fill.opacity(configuration.isPressed ? 0.8 : 1), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .opacity(on ? 1 : 0.4)
    }
}

struct QuietButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { Quiet(configuration: configuration) }

    private struct Quiet: View {
        let configuration: Configuration
        @State private var over = false
        var body: some View {
            configuration.label
                .say(Size.body, .medium)
                .padding(.horizontal, 16)
                .frame(height: 32)
                .background(configuration.isPressed || over ? Tone.pressed : Tone.raised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .onHover { over = $0 }
        }
    }
}

/// A round button that holds one sign.
struct SignButton: View {
    let sign: String
    let name: String
    var filled = false
    let act: () -> Void
    @State private var over = false

    var body: some View {
        Button(action: act) {
            Image(systemName: sign)
                .font(.system(size: Size.body, weight: .semibold))
                .foregroundStyle(filled ? Tone.onPrimary : over ? Tone.text : Tone.muted)
                .frame(width: 32, height: 32)
                .background(filled ? Tone.primary : over ? Tone.raised : .clear, in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .onHover { over = $0 }
        .help(name)
        .accessibilityLabel(name)
    }
}
