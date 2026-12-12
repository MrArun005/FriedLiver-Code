import AppKit
import CompanionCore

/// A character of your own: a file in one of the characters folders.
struct OwnCharacter: Equatable {
    let file: String
    let url: URL
    var name: String { CharacterLibrary.displayName(ofFile: file) }
}

/// Where characters come from: the eight in the app, and pictures or clips of your own from the Companion's
/// Characters folder, a folder you chose, and the folder the editor's Companion is set to use.
final class CharacterStore {
    private let defaults = UserDefaults.standard
    private let files = FileManager.default

    /// ~/Library/Application Support/Companion/Characters: made on first use, so there is a place to drop files.
    var ownFolder: URL {
        let base = files.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? URL(fileURLWithPath: NSHomeDirectory())
        return base.appendingPathComponent("Companion/Characters", isDirectory: true)
    }

    var chosenFolder: URL? {
        get { defaults.string(forKey: "charactersFolder").map { URL(fileURLWithPath: $0, isDirectory: true) } }
        set { defaults.set(newValue?.path, forKey: "charactersFolder") }
    }

    /// The folder FriedLiver's own Companion setting names, when FriedLiver is set up on this Mac.
    var editorFolder: URL? {
        let home = NSHomeDirectory()
        let settings = URL(fileURLWithPath: home).appendingPathComponent(FriedLiverSettings.relativePath)
        guard let text = try? String(contentsOf: settings, encoding: .utf8),
              let path = FriedLiverSettings.companionFolder(inSettings: text, home: home) else { return nil }
        return URL(fileURLWithPath: path, isDirectory: true)
    }

    private var folders: [URL] {
        try? files.createDirectory(at: ownFolder, withIntermediateDirectories: true)
        var seen = Set<String>()
        return [chosenFolder, editorFolder, ownFolder].compactMap { $0 }.filter { seen.insert($0.standardizedFileURL.path).inserted }
    }

    /// Your characters, by name; a file of the same name in an earlier folder wins.
    func own() -> [OwnCharacter] {
        var byFile: [String: OwnCharacter] = [:]
        for folder in folders {
            let names = (try? files.contentsOfDirectory(atPath: folder.path)) ?? []
            for file in CharacterLibrary.characters(in: names) where byFile[file] == nil {
                byFile[file] = OwnCharacter(file: file, url: folder.appendingPathComponent(file))
            }
        }
        return byFile.values.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    var choice: CharacterChoice {
        get { CharacterChoice(saved: defaults.string(forKey: "character")) }
        set { defaults.set(newValue.saved, forKey: "character") }
    }

    /// The page the window shows for the chosen character. A file that is gone, too big or unreadable
    /// falls back to the first built-in one.
    func html(for choice: CharacterChoice) -> String {
        let body: String
        switch choice {
        case .builtIn(let name):
            body = CharacterArt.svg(named: name) ?? CharacterArt.placeholder
        case .file(let file):
            body = ownBody(file) ?? CharacterArt.svg(named: Cast.fallback) ?? CharacterArt.placeholder
        }
        return """
        <!doctype html><meta charset="utf-8">
        <style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}svg,img,video{display:block;width:100%;height:100%;object-fit:contain;object-position:center bottom}</style>
        \(body)
        """
    }

    private func ownBody(_ file: String) -> String? {
        guard let character = own().first(where: { $0.file == file }), let kind = CharacterLibrary.kind(ofFile: file),
              let size = (try? files.attributesOfItem(atPath: character.url.path))?[.size] as? Int, size > 0, size <= CharacterLibrary.maxBytes,
              let data = try? Data(contentsOf: character.url) else { return nil }
        switch kind {
        case .svg:
            // Shown as an image, never as markup of the page: a picture file cannot run script here.
            return "<img alt=\"\" src=\"data:image/svg+xml;base64,\(data.base64EncodedString())\">"
        case .image(let mime):
            return "<img alt=\"\" src=\"data:\(mime);base64,\(data.base64EncodedString())\">"
        case .video(let mime):
            return "<video autoplay loop muted playsinline src=\"data:\(mime);base64,\(data.base64EncodedString())\"></video>"
        }
    }

    /// Asks for a folder of characters.
    func chooseFolder() -> Bool {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.prompt = "Use This Folder"
        panel.message = "Choose the folder that holds your characters (pictures or short clips)."
        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, let url = panel.url else { return false }
        chosenFolder = url
        return true
    }
}
