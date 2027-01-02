import SwiftUI

/// Maya herself: still when nothing runs, moving while she works, and warm when she needs the person.
struct Orb: View {
    enum Mood { case rest, listening(Double), working, needsYou }
    var mood: Mood
    var size: CGFloat = 32
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: resting || still)) { clock in
            let t = resting || still ? 0 : clock.date.timeIntervalSinceReferenceDate
            ZStack {
                Circle().fill(RadialGradient(colors: [core.opacity(0.95), core.opacity(0.35)], center: .init(x: 0.35, y: 0.3), startRadius: 0, endRadius: size * 0.75))
                Circle().trim(from: 0, to: 0.3)
                    .stroke(core, style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
                    .rotationEffect(.degrees(t.truncatingRemainder(dividingBy: 2) * 180))
                    .padding(-4)
                    .opacity(working ? 0.9 : 0)
            }
            .scaleEffect(pulse(t))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private var resting: Bool { if case .rest = mood { return true } else { return false } }
    private var working: Bool { if case .working = mood { return true } else { return false } }
    private var core: Color { if case .needsYou = mood { return Tone.needsYou } else { return Tone.primary } }
    private func pulse(_ t: Double) -> Double {
        switch mood {
        case .rest: return 1
        case .listening(let level): return 0.9 + min(1, level) * 0.25
        case .working: return 0.88 + sin(t * 3) * 0.03
        case .needsYou: return 1 + sin(t * 4) * 0.04
        }
    }
}

struct TalkView: View {
    @ObservedObject var maya: Maya
    @ObservedObject var mic: Talk
    @State private var draft = ""
    @State private var allSteps = false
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
                    if !maya.steps.isEmpty { StepList(steps: maya.steps, busy: maya.busy, all: $allSteps) }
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
    private var mood: Orb.Mood {
        if !maya.cards.isEmpty { return .needsYou }
        if mic.on, !maya.busy || !mic.words.isEmpty { return .listening(mic.level) }
        return maya.busy ? .working : .rest
    }

    private var bar: some View {
        HStack(spacing: 16) {
            Orb(mood: mood)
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

struct StepList: View {
    let steps: [Step]
    let busy: Bool
    @Binding var all: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if steps.count > 3 {
                Button { withAnimation(.snappy(duration: 0.2)) { all.toggle() } } label: {
                    HStack(spacing: 8) {
                        Text("\(steps.count) steps").say(Size.small, .medium, Tone.muted)
                        Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).foregroundStyle(Tone.muted).rotationEffect(.degrees(all ? 180 : 0))
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            ForEach(all ? Array(steps.suffix(12)) : Array(steps.suffix(3))) { step in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    sign(step).frame(width: 16)
                    Text(step.title).say(Size.body, .regular, step.state == "running" ? Tone.text : Tone.soft).lineLimit(1).truncationMode(.middle)
                }
            }
        }
    }

    @ViewBuilder private func sign(_ step: Step) -> some View {
        switch step.state {
        case "done": Image(systemName: "checkmark").font(.system(size: Size.small, weight: .semibold)).foregroundStyle(Tone.ok).accessibilityLabel("Done")
        case "failed": Image(systemName: "xmark").font(.system(size: Size.small, weight: .semibold)).foregroundStyle(Tone.bad).accessibilityLabel("Did not work")
        default: Circle().fill(Tone.text).frame(width: 6, height: 6).accessibilityLabel("Now")
        }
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

/// While she works in front of the person: small, out of the way, and always with a Stop.
struct PillView: View {
    @ObservedObject var maya: Maya
    @ObservedObject var mic: Talk
    var open: () -> Void

    var body: some View {
        HStack(spacing: 16) {
            Button(action: open) {
                HStack(spacing: 16) {
                    Orb(mood: .working, size: 16)
                    Text(mic.words.isEmpty ? maya.step?.title ?? "Thinking…" : mic.words).say(Size.body, .medium).lineLimit(1).truncationMode(.middle).frame(maxWidth: 320, alignment: .leading)
                    if !maya.next.isEmpty { Text("+\(maya.next.count)").say(Size.small, .semibold, Tone.muted).accessibilityLabel("\(maya.next.count) more after this") }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Opens Maya")
            SignButton(sign: "stop.fill", name: "Stop", filled: true) { maya.stop() }.scaleEffect(0.8)
        }
        .padding(.leading, 16)
        .padding(.trailing, 4)
        .frame(height: 40)
    }
}

extension Notification.Name {
    static let mayaShown = Notification.Name("mayaShown")
}
