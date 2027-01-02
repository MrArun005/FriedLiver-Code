import Security
import SwiftUI

/// The keys for online models: in the Mac's own keychain, each under the address it is for.
enum Keys {
    private static func query(_ url: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "Maya", kSecAttrAccount as String: url]
    }

    static func get(_ url: String) -> String? {
        var q = query(url)
        q[kSecReturnData as String] = true
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    static func set(_ url: String, _ key: String) {
        SecItemDelete(query(url) as CFDictionary)
        guard !key.isEmpty else { return }
        var q = query(url)
        q[kSecValueData as String] = Data(key.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        SecItemAdd(q as CFDictionary, nil)
    }
}

/// Who she can think with: what the person is signed in to, what runs on this Mac, or any online model with their own key.
struct ModelsView: View {
    @ObservedObject var maya: Maya
    @State private var provider = 0
    @State private var address = ""
    @State private var key = ""
    @State private var search = ""
    @State private var asked = ""

    private static let agents: [(id: String, name: String)] = [("claude", "Claude"), ("codex", "Codex"), ("gemini", "Gemini"), ("antigravity", "Antigravity"), ("copilot", "Copilot"), ("opencode", "OpenCode")]
    private static let providers: [(name: String, url: String)] = [
        ("OpenRouter", "https://openrouter.ai/api/v1"), ("OpenAI", "https://api.openai.com/v1"), ("Google", "https://generativelanguage.googleapis.com/v1beta/openai"),
        ("Groq", "https://api.groq.com/openai/v1"), ("Mistral", "https://api.mistral.ai/v1"), ("DeepSeek", "https://api.deepseek.com/v1"), ("xAI", "https://api.x.ai/v1"), ("Other address", ""),
    ]

    static func name(_ s: Settings) -> String {
        s.agent == "own" ? (s.own?.model.split(separator: "/").last.map(String.init) ?? "A model") : agents.first { $0.id == s.agent }?.name ?? s.agent
    }

    /// That name where there is little room.
    static func short(_ s: Settings) -> String {
        let all = name(s)
        return all.count > 28 ? "\(all.prefix(16))…\(all.suffix(10))" : all
    }

    private var url: String { Self.providers[provider].url.isEmpty ? address.trimmingCharacters(in: .whitespaces) : Self.providers[provider].url }
    private var signedIn: [(id: String, name: String)] { Self.agents.filter { maya.found.contains($0.id) } }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            PageHead(name: "Maya thinks with") { maya.page = .settings }
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if !signedIn.isEmpty {
                        part("Signed in on this Mac") {
                            ForEach(signedIn, id: \.id) { a in choice(a.name, "", on: maya.settings.agent == a.id) { maya.choose { $0.agent = a.id } } }
                        }
                    }
                    part("Running on this Mac") {
                        if maya.here.isEmpty {
                            Text("Nothing found. Open Ollama or LM Studio with a model that can use tools, then look again.").say(Size.small, .regular, Tone.muted).fixedSize(horizontal: false, vertical: true)
                            Button("Look again") { maya.lookForModels() }.buttonStyle(QuietButton())
                        }
                        ForEach(maya.here, id: \.url) { place in
                            ForEach(place.models, id: \.self) { m in choice(m, place.name, on: chosen(place.url, m)) { take(place.url, m) } }
                        }
                    }
                    part("Online, with your own key") {
                        HStack(spacing: 8) {
                            Menu(Self.providers[provider].name) {
                                ForEach(Self.providers.indices, id: \.self) { i in Button(Self.providers[i].name) { provider = i; key = ""; asked = "" } }
                            }
                            .menuStyle(.borderlessButton).fixedSize()
                            .padding(.horizontal, 8).frame(height: 32)
                            .background(Tone.raised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            if Self.providers[provider].url.isEmpty { Box(hint: "https://…/v1", text: $address) }
                            Box(hint: Keys.get(url) == nil ? "Key" : "Key saved", text: $key, hidden: true)
                            Button("Connect", action: connect).buttonStyle(FilledButton()).disabled(url.isEmpty)
                        }
                        Text("The key stays in this Mac’s keychain and is sent only to that address. The provider may charge you for what she uses.").say(Size.small, .regular, Tone.muted).fixedSize(horizontal: false, vertical: true)
                        if !asked.isEmpty, asked == maya.online?.url {
                            if let t = maya.online?.trouble { Label(t, systemImage: "exclamationmark.circle").say(Size.body, .regular, Tone.bad) }
                            let all = maya.online?.models ?? []
                            if all.count > 8 { Box(hint: "Find among \(all.count) models", text: $search) }
                            ForEach(all.filter { search.isEmpty || $0.localizedCaseInsensitiveContains(search) }.prefix(40), id: \.self) { m in
                                choice(m, "", on: chosen(asked, m)) { take(asked, m) }
                            }
                        }
                    }
                }
                .padding(24)
            }
            .frame(height: 440)
        }
        .onAppear { maya.lookForModels() }
    }

    private func part<Inside: View>(_ name: String, @ViewBuilder _ inside: () -> Inside) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(name).say(Size.small, .semibold, Tone.muted)
            inside()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func choice(_ name: String, _ note: String, on: Bool, act: @escaping () -> Void) -> some View {
        Button(action: act) {
            HStack(spacing: 8) {
                Text(name).say(Size.body, .medium).lineLimit(1).truncationMode(.middle)
                Spacer()
                if !note.isEmpty { Text(note).say(Size.small, .regular, Tone.muted) }
                Image(systemName: "checkmark").font(.system(size: Size.small, weight: .semibold)).foregroundStyle(Tone.ok).opacity(on ? 1 : 0)
            }
            .padding(.horizontal, 16)
            .frame(height: 40)
            .background(on ? Tone.pressed : Tone.raised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func chosen(_ url: String, _ model: String) -> Bool { maya.settings.agent == "own" && maya.settings.own == .init(url: url, model: model) }

    private func take(_ url: String, _ model: String) {
        maya.choose {
            $0.own = .init(url: url, model: model)
            $0.agent = "own"
        }
    }

    private func connect() {
        if !key.isEmpty { Keys.set(url, key) }
        key = ""
        search = ""
        asked = url
        maya.models(at: url)
    }
}

struct Box: View {
    let hint: String
    @Binding var text: String
    var hidden = false
    var body: some View {
        Group {
            if hidden { SecureField("", text: $text, prompt: Text(hint).foregroundStyle(Tone.muted)) } else { TextField("", text: $text, prompt: Text(hint).foregroundStyle(Tone.muted)) }
        }
        .textFieldStyle(.plain).say(Size.body)
        .padding(.horizontal, 16).frame(height: 32)
        .background(Tone.raised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

struct PageHead: View {
    let name: String
    let back: () -> Void
    var body: some View {
        HStack(spacing: 8) {
            SignButton(sign: "chevron.left", name: "Back", act: back)
            Text(name).say(Size.title, .semibold)
            Spacer()
        }
        .padding(.horizontal, 16)
        .frame(height: 72)
        Divider().overlay(Tone.line)
    }
}
