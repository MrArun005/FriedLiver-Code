import ApplicationServices
import SwiftUI

/// What macOS must allow before she can see and use other apps.
@MainActor
final class Allowed: ObservableObject {
    @Published var uses = AXIsProcessTrusted()
    @Published var sees = CGPreflightScreenCaptureAccess()
    private var timer: Timer?

    /// macOS tells nobody when the person turns it on: looked at while a page that shows it is open.
    func watch(_ on: Bool) {
        timer?.invalidate()
        timer = on ? Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in Task { @MainActor in self?.look() } } : nil
        look()
    }

    private func look() {
        uses = AXIsProcessTrusted()
        sees = CGPreflightScreenCaptureAccess()
    }

    func askToUse() {
        _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
        open("Privacy_Accessibility")
    }

    func askToSee() {
        _ = CGRequestScreenCaptureAccess()
        open("Privacy_ScreenCapture")
    }

    private func open(_ page: String) {
        if let u = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(page)") { NSWorkspace.shared.open(u) }
    }
}

struct Row<Right: View>: View {
    let name: String
    let note: String
    @ViewBuilder var right: Right

    var body: some View {
        HStack(alignment: .center, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text(name).say(Size.body, .medium)
                Text(note).say(Size.small, .regular, Tone.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 16)
            right
        }
        .frame(minHeight: 40)
    }
}

/// Two choices side by side.
struct Pick: View {
    let choices: [(value: String, name: String)]
    let now: String
    let choose: (String) -> Void

    var body: some View {
        HStack(spacing: 2) {
            ForEach(choices, id: \.value) { c in
                Button { choose(c.value) } label: {
                    Text(c.name)
                        .say(Size.body, .medium, c.value == now ? Tone.onPrimary : Tone.soft)
                        .padding(.horizontal, 16)
                        .frame(height: 28)
                        .background(c.value == now ? Tone.primary : .clear, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(c.value == now ? .isSelected : [])
            }
        }
        .padding(2)
        .background(Tone.raised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

struct AllowRow: View {
    let name: String
    let note: String
    let on: Bool
    let ask: () -> Void
    var body: some View {
        Row(name: name, note: note) {
            if on {
                Label("On", systemImage: "checkmark").say(Size.body, .medium, Tone.ok)
            } else {
                Button("Turn on", action: ask).buttonStyle(QuietButton())
            }
        }
    }
}

struct SettingsView: View {
    @ObservedObject var maya: Maya
    @ObservedObject var allowed: Allowed

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            PageHead(name: "Settings") { maya.page = UserDefaults.standard.bool(forKey: "welcomed") ? .talk : .welcome }
            VStack(alignment: .leading, spacing: 16) {
                Row(name: "Maya thinks with", note: "Claude, Codex and others, a model on this Mac, or any online.") {
                    Button { maya.page = .models } label: {
                        HStack(spacing: 8) {
                            Text(ModelsView.name(maya.settings)).lineLimit(1).truncationMode(.middle).frame(maxWidth: 200)
                            Image(systemName: "chevron.right").font(.system(size: Size.small, weight: .semibold)).foregroundStyle(Tone.muted)
                        }
                    }
                    .buttonStyle(QuietButton())
                }
                Row(name: "Asks you", note: maya.settings.asks == "money" ? "Paying, deleting and what can’t be undone always ask." : "She asks before each step that changes something.") {
                    Pick(choices: [("money", "For money only"), ("steps", "At each step")], now: maya.settings.asks) { v in maya.choose { $0.asks = v } }
                }
                Row(name: "Works", note: maya.settings.works == "front" ? "You see the cursor move and the apps open." : "She keeps out of your way where an app allows it.") {
                    Pick(choices: [("front", "In front"), ("background", "Behind")], now: maya.settings.works) { v in maya.choose { $0.works = v } }
                }
                Row(name: "Small requests on this Mac", note: "Apple’s own model does things like “too loud” at once. Needs Apple Intelligence.") {
                    Toggle("", isOn: Binding(get: { maya.settings.small }, set: { v in maya.choose { $0.small = v } })).toggleStyle(.switch).labelsHidden().tint(Tone.ok)
                }
                Divider().overlay(Tone.line)
                AllowRow(name: "Use apps", note: "Accessibility: to press and type for you.", on: allowed.uses) { allowed.askToUse() }
                AllowRow(name: "See the screen", note: "Screen Recording: to see what an app shows.", on: allowed.sees) { allowed.askToSee() }
            }
            .padding(24)
        }
        .onAppear { allowed.watch(true) }
        .onDisappear { allowed.watch(false) }
    }
}

/// The first start: what she needs, on one page.
struct WelcomeView: View {
    @ObservedObject var maya: Maya
    @ObservedObject var allowed: Allowed
    var done: () -> Void
    @State private var asks = "money"

    private var thinks: Bool { maya.settings.agent == "own" || !maya.found.isEmpty || !maya.here.isEmpty }

    /// What she would start with: what was chosen, else the first there is.
    private var first: Settings {
        var s = maya.settings
        if s.agent == "own" || maya.found.contains(s.agent) { return s }
        if let agent = maya.found.first {
            s.agent = agent
        } else if let place = maya.here.first, let model = place.models.first {
            s.own = .init(url: place.url, model: model)
            s.agent = "own"
        }
        return s
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            HStack(spacing: 16) {
                Orb(mood: .rest, size: 40)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Hi, I’m Maya").say(Size.title, .semibold)
                    Text("Tell me what to do on this Mac, and I’ll do it.").say(Size.body, .regular, Tone.muted)
                }
            }
            VStack(alignment: .leading, spacing: 16) {
                AllowRow(name: "Use apps", note: "Accessibility: to press and type for you.", on: allowed.uses) { allowed.askToUse() }
                AllowRow(name: "See the screen", note: "Screen Recording: to see what an app shows.", on: allowed.sees) { allowed.askToSee() }
                Row(name: "A model to think with", note: !maya.ready || thinks ? "You can change it any time in Settings." : "Claude, Codex, a model on this Mac, or any online with your key.") {
                    Button(thinks ? ModelsView.name(first) : "Choose") { maya.page = .models }.buttonStyle(QuietButton())
                }
                Row(name: "Ask you", note: asks == "money" ? "I work on my own. Paying, deleting and what can’t be undone always ask." : "I ask before each step that changes something.") {
                    Pick(choices: [("money", "For money only"), ("steps", "At each step")], now: asks) { asks = $0 }
                }
            }
            HStack {
                Text("Call me any time with ⌥ Space").say(Size.small, .regular, Tone.muted)
                Spacer()
                Button("Start") {
                    maya.choose { s in
                        let with = first
                        s = with
                        s.asks = asks
                    }
                    done()
                }
                .buttonStyle(FilledButton())
                .disabled(!maya.ready || !thinks)
            }
        }
        .padding(24)
        .onAppear { allowed.watch(true) }
        .onDisappear { allowed.watch(false) }
    }
}
