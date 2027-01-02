import CompanionCore
import SwiftUI

/// Maya's sign, her voice bars as an M: still when nothing runs, moving while she listens and works, warm when she needs the person.
struct Sphere: View {
    enum Mood { case rest, listening(Double), working, needsYou }
    var mood: Mood
    var size: CGFloat = 32
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: resting || still)) { clock in
            let t = resting || still ? 0 : clock.date.timeIntervalSinceReferenceDate
            ZStack(alignment: .topLeading) {
                ForEach(0..<5, id: \.self) { i in
                    let m = Orb.mark[i]
                    let high = size * 0.72 * (m.bottom - m.top)
                    Capsule().fill(core).frame(width: size * 0.11, height: high)
                        .scaleEffect(y: beat(t, i))
                        .offset(x: size * (0.055 + 0.195 * CGFloat(i)), y: size * 0.14 + size * 0.72 * m.top)
                }
            }
            .frame(width: size, height: size, alignment: .topLeading)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private var resting: Bool { if case .rest = mood { return true } else { return false } }
    private var core: Color { if case .needsYou = mood { return Tone.needsYou } else { return Tone.primary } }
    /// How tall a bar is now, of its own height.
    private func beat(_ t: Double, _ i: Int) -> CGFloat {
        switch mood {
        case .rest, .needsYou: return 1
        case .listening(let level): return 0.55 + min(1, level) * 0.45 * (0.6 + 0.4 * sin(t * 9 + Double(i) * 1.7))
        case .working: return 0.9 + 0.1 * sin(t * 4 + Double(i) * 0.9)
        }
    }
}

struct TalkView: View {
    @ObservedObject var maya: Maya
    @ObservedObject var mic: Talk
    @ObservedObject var allowed: Allowed
    @State private var draft = ""
    @FocusState private var typing: Bool
    var send: (String) -> Void

    private let ideas = ["Open my calendar for tomorrow", "Find the newest PDF in Downloads", "Play something calm"]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            bar
            if !(shown + maya.note).isEmpty || !maya.next.isEmpty || !maya.cards.isEmpty || !(trouble + mic.note).isEmpty || maya.busy {
                Divider().overlay(Tone.line)
                VStack(alignment: .leading, spacing: 16) {
                    if !maya.request.isEmpty {
                        Text(maya.request).say(Size.body, .regular, Tone.muted).lineLimit(2)
                    }
                    if !maya.held.isEmpty {
                        AllowRow(name: "First, let me use your apps", note: "Turn on Maya under Accessibility. I start as soon as you do.", on: allowed.uses) { allowed.askToUse() }
                    }
                    if maya.busy, maya.cards.isEmpty { Text(maya.step?.title ?? "Thinking…").say(Size.body, .regular, Tone.soft).lineLimit(1).truncationMode(.middle) }
                    ForEach(maya.cards) { card in CardView(card: card) { allow, values in maya.answer(card, allow: allow, values: values) }.id(card.id) }
                    if !maya.answer.isEmpty { Answer(text: maya.answer) }
                    if !maya.note.isEmpty { Text(maya.note).say(Size.body).textSelection(.enabled).fixedSize(horizontal: false, vertical: true) }
                    if !maya.next.isEmpty { NextList(jobs: maya.next) { maya.drop($0) } }
                    if !mic.note.isEmpty { Text(mic.note).say(Size.small, .regular, Tone.muted) }
                    if !trouble.isEmpty {
                        Label(trouble, systemImage: "exclamationmark.circle").say(Size.body, .regular, Tone.bad).fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(24)
                .frame(maxWidth: .infinity, alignment: .leading)
            } else if maya.ready {
                Divider().overlay(Tone.line)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(ideas, id: \.self) { idea in IdeaRow(idea: idea) { send(idea) } }
                }
                .padding(8)
            }
        }
        .onAppear { typing = true }
        .onReceive(NotificationCenter.default.publisher(for: .mayaShown)) { _ in typing = true }
    }

    private var shown: String { maya.request + maya.answer }
    private var trouble: String { maya.trouble.isEmpty ? mic.trouble : maya.trouble }
    private var mood: Sphere.Mood {
        if !maya.cards.isEmpty { return .needsYou }
        if mic.on, !maya.busy || !mic.words.isEmpty { return .listening(mic.level) }
        return maya.busy ? .working : .rest
    }

    private var bar: some View {
        HStack(spacing: 16) {
            Sphere(mood: mood)
            TextField("", text: mic.words.isEmpty ? $draft : .constant(mic.words), prompt: Text(hint).foregroundStyle(Tone.muted))
                .textFieldStyle(.plain)
                .say(Size.title, .regular)
                .focused($typing)
                .onSubmit(go)
                .accessibilityLabel("What should Maya do?")
            HStack(spacing: 4) {
                if !maya.busy, !shown.isEmpty { SignButton(sign: "plus", name: "New chat") { draft = ""; maya.fresh() } }
                SignButton(sign: mic.on ? "waveform" : "mic", name: mic.on ? "Stop listening" : "Talk", filled: mic.on && !maya.busy) { mic.toggle() }
                if maya.busy {
                    SignButton(sign: "stop.fill", name: "Stop", filled: true) { maya.stop() }
                } else {
                    SignButton(sign: "slider.horizontal.3", name: "Settings") { maya.page = .settings }
                }
            }
        }
        .padding(.horizontal, 24)
        .frame(height: 72)
    }

    private var hint: String {
        if !maya.ready { return "Waking up…" }
        if mic.on, !maya.busy { return "Listening…" }
        return maya.busy ? "Add, change or ask something…" : "What should I do?"
    }

    private func go() {
        guard maya.ready else { return }
        send(draft)
        draft = ""
    }
}

private struct IdeaRow: View {
    let idea: String
    let act: () -> Void
    @State private var over = false
    var body: some View {
        Button(action: act) {
            HStack(spacing: 16) {
                Image(systemName: "arrow.turn.down.right").font(.system(size: Size.small, weight: .medium)).foregroundStyle(Tone.muted).frame(width: 32)
                Text(idea).say(Size.body, .regular, Tone.soft)
                Spacer()
            }
            .padding(.horizontal, 16)
            .frame(height: 40)
            .background(over ? Tone.raised : .clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { over = $0 }
    }
}

/// What waits for the job at work, each taken off with a click.
struct NextList: View {
    let jobs: [Later]
    let drop: (Later) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Next").say(Size.small, .semibold, Tone.muted)
            ForEach(jobs.prefix(6)) { job in
                HStack(spacing: 8) {
                    Circle().strokeBorder(Tone.muted, lineWidth: 1).frame(width: 6, height: 6).frame(width: 16)
                    Text(job.text).say(Size.body, .regular, Tone.soft).lineLimit(1).truncationMode(.tail)
                    Spacer()
                    Button { drop(job) } label: {
                        Image(systemName: "xmark").font(.system(size: 9, weight: .semibold)).foregroundStyle(Tone.muted).frame(width: 24, height: 16).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Take off: \(job.text)")
                }
            }
            if jobs.count > 6 { Text("and \(jobs.count - 6) more").say(Size.small, .regular, Tone.muted).padding(.leading, 24) }
        }
    }
}

struct Answer: View {
    let text: String
    @State private var height: CGFloat = 0

    var body: some View {
        ScrollView {
            Text(styled).say(Size.lead).lineSpacing(4).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(GeometryReader { g in Color.clear.preference(key: Tall.self, value: g.size.height) })
        }
        .onPreferenceChange(Tall.self) { height = $0 }
        .scrollBounceBehavior(.basedOnSize)
        .frame(height: min(max(height, 20), 320))
    }

    private var styled: AttributedString {
        (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
    }
}

private struct Tall: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// What waits for the person, alone under her button once they click that: one card, or the switch macOS needs first.
struct AskView: View {
    @ObservedObject var maya: Maya
    @ObservedObject var allowed: Allowed
    var hide: () -> Void

    var body: some View {
        Group {
            if let card = maya.cards.first {
                CardView(card: card, alone: true) { allow, values in maya.answer(card, allow: allow, values: values) }.id(card.id)
            } else {
                AllowRow(name: "First, let me use your apps", note: "Turn on Maya under Accessibility. I start as soon as you do.", on: allowed.uses) { allowed.askToUse() }.padding(16)
            }
        }
        .frame(width: 400)
        .overlay(alignment: .topTrailing) { SignButton(sign: "xmark", name: "Hide", act: hide).scaleEffect(0.8).padding(4) }
    }
}

extension Notification.Name {
    static let mayaShown = Notification.Name("mayaShown")
}
