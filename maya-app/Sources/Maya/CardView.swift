import SwiftUI

/// What waits for the person: a click for most, a held button for money and what cannot be undone, an answer for a question.
struct CardView: View {
    let card: Card
    /// It is all her window shows: no frame of its own.
    var alone = false
    let answer: (Bool, [String: Any]) -> Void
    @State private var picks: [String: Set<String>] = [:]
    @State private var typed: [String: String] = [:]

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 8) {
                Label(head, systemImage: card.money ? "creditcard" : card.kind == "question" ? "questionmark.circle" : "hand.raised")
                    .say(Size.small, .semibold, Tone.needsYou)
                Text(card.title).say(Size.lead, .semibold).fixedSize(horizontal: false, vertical: true)
                if !card.detail.isEmpty {
                    Text(card.detail).say(Size.body, .regular, Tone.soft).lineLimit(6).textSelection(.enabled)
                }
            }
            ForEach(card.fields ?? [], id: \.key) { field in question(field) }
            HStack(spacing: 8) {
                Spacer()
                Button(card.kind == "question" ? "Skip" : "Don’t allow") { answer(false, [:]) }.buttonStyle(QuietButton())
                if card.hold {
                    HoldButton(name: card.money ? "Hold to pay" : "Hold to allow") { answer(true, [:]) }
                } else {
                    Button(card.kind == "question" ? "Answer" : "Allow") { answer(true, values) }.buttonStyle(FilledButton()).disabled(!whole)
                }
            }
        }
        .padding(16)
        .background(alone ? .clear : Tone.raised, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Tone.needsYou.opacity(alone ? 0 : 0.35)))
        .accessibilityElement(children: .contain)
    }

    private var head: String {
        if card.money { return "Spends money" }
        if card.kind == "question" { return "Maya asks" }
        return card.hold ? "Can’t be undone" : "Needs your OK"
    }

    @ViewBuilder private func question(_ f: Card.Field) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if f.title != card.title, !f.title.isEmpty { Text(f.title).say(Size.body, .medium, Tone.soft) }
            if f.type == "boolean" {
                option(f, .init(value: "true", title: "Yes"))
                option(f, .init(value: "false", title: "No"))
            } else if let options = f.options {
                ForEach(options, id: \.value) { option(f, $0) }
            } else {
                TextField("", text: Binding(get: { typed[f.key] ?? "" }, set: { typed[f.key] = $0 }), prompt: Text("Your answer").foregroundStyle(Tone.muted))
                    .textFieldStyle(.plain).say(Size.body)
                    .padding(.horizontal, 16).frame(height: 32)
                    .background(Tone.raised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
        }
    }

    private func option(_ f: Card.Field, _ o: Card.Option) -> some View {
        let on = picks[f.key]?.contains(o.value) ?? false
        return Button {
            var now = picks[f.key] ?? []
            if f.type != "multi" { now = [] }
            if on { now.remove(o.value) } else { now.insert(o.value) }
            picks[f.key] = now
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.system(size: Size.body)).foregroundStyle(on ? Tone.text : Tone.muted)
                VStack(alignment: .leading, spacing: 2) {
                    Text(o.title).say(Size.body, .medium)
                    if let d = o.description { Text(d).say(Size.small, .regular, Tone.muted) }
                }
                Spacer()
            }
            .padding(.horizontal, 16).padding(.vertical, 8)
            .background(on ? Tone.pressed : Tone.raised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private var values: [String: Any] {
        var all: [String: Any] = [:]
        for f in card.fields ?? [] {
            if let p = picks[f.key], let one = p.first {
                all[f.key] = f.type == "multi" ? Array(p) as Any : f.type == "boolean" ? (one == "true") as Any : one as Any
            } else if let t = typed[f.key], !t.isEmpty {
                if f.type == "number" { if let n = Double(t) { all[f.key] = n } } else { all[f.key] = t }
            }
        }
        return all
    }

    /// Everything that must be answered is.
    private var whole: Bool {
        let given = values
        return (card.fields ?? []).allSatisfy { $0.required != true || given[$0.key] != nil } && (card.fields == nil || !given.isEmpty)
    }
}

/// Allowed only by holding it: a click, or a key pressed by mistake, does nothing.
struct HoldButton: View {
    let name: String
    let act: () -> Void
    private let needed = 1.0
    @State private var held = false
    @State private var done = false

    var body: some View {
        Text(name)
            .say(Size.body, .medium, Tone.onPrimary)
            .padding(.horizontal, 16)
            .frame(height: 32)
            .background {
                GeometryReader { g in
                    Tone.needsYou
                    Color.black.opacity(0.25).frame(width: held ? g.size.width : 0).animation(held ? .linear(duration: needed) : .easeOut(duration: 0.15), value: held)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .onLongPressGesture(minimumDuration: needed, maximumDistance: 40) {
                guard !done else { return }
                done = true
                act()
            } onPressingChanged: { held = $0 }
            .accessibilityLabel("\(name). Press and hold.")
            .accessibilityAddTraits(.isButton)
    }
}
