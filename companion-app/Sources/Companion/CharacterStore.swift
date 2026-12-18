import AppKit
import CompanionCore

/// A character of your own: a file in one of the characters folders.
struct OwnCharacter: Equatable {
    let file: String
    let url: URL
    /// Its run-in picture, `<name>-run.<ext>` beside it, for its move.
    let run: URL?
    /// It is another character's run-in picture: still shown if it is the one you chose, but not listed.
    let isRun: Bool
    /// The folder inside the characters folder it is kept in, the set it is listed with; "" at the top.
    let group: String
    var name: String { CharacterLibrary.displayName(ofFile: file) }
}

/// Where characters come from: the eight in the app, and pictures or clips of your own from the Companion's
/// Characters folder, a folder you chose, and the folder the editor's Companion is set to use. The same
/// folders hold the characters' moves.
final class CharacterStore {
    private let defaults = UserDefaults.standard
    private let files = FileManager.default
    // ponytail: kept for the run of the app, so a picture changed on disk shows its old still until restart
    private var stills: [String: NSImage] = [:]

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

    /// Each characters folder, then the folders right inside it: a set of characters is often kept in its own.
    private var folders: [URL] {
        try? files.createDirectory(at: ownFolder, withIntermediateDirectories: true)
        var seen = Set<String>()
        return roots.flatMap { [$0] + inside($0) }.filter { seen.insert($0.standardizedFileURL.path).inserted }
    }

    private var roots: [URL] { [chosenFolder, editorFolder, ownFolder].compactMap { $0 } }

    private func inside(_ folder: URL) -> [URL] {
        let all = (try? files.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles])) ?? []
        return all.filter { (try? $0.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true }.sorted { $0.path < $1.path }
    }

    /// Your characters, by name; a file of the same name in an earlier folder wins.
    func own() -> [OwnCharacter] {
        var byFile: [String: OwnCharacter] = [:]
        let top = Set(roots.map { $0.standardizedFileURL.path })
        for folder in folders {
            let group = top.contains(folder.standardizedFileURL.path) ? "" : folder.lastPathComponent
            let names = (try? files.contentsOfDirectory(atPath: folder.path)) ?? []
            for file in CharacterLibrary.characters(in: names) where byFile[file] == nil {
                let run = CharacterLibrary.runFile(for: file, in: names).map(folder.appendingPathComponent)
                byFile[file] = OwnCharacter(file: file, url: folder.appendingPathComponent(file), run: run, isRun: CharacterLibrary.isRunPicture(file, in: names), group: group)
            }
        }
        return byFile.values.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    /// A still of one of your characters for the picker; a clip has none.
    func still(of character: OwnCharacter) -> NSImage? {
        still(character.url.path) { NSImage(contentsOf: character.url) }
    }

    func still(ofBuiltIn name: String) -> NSImage? {
        still("builtin:\(name)") { CharacterArt.svg(named: name).flatMap { NSImage(data: Data($0.utf8)) } }
    }

    private func still(_ key: String, _ make: () -> NSImage?) -> NSImage? {
        if let made = stills[key] { return made }
        let made = make()
        stills[key] = made
        return made
    }

    /// The moves files of the characters folders, in the order they are run; a name in an earlier folder wins.
    func moves() -> [String] {
        var byName: [String: String] = [:]
        for folder in folders {
            let names = (try? files.contentsOfDirectory(atPath: folder.path)) ?? []
            for file in CharacterLibrary.moves(in: names) where byName[file] == nil {
                let url = folder.appendingPathComponent(file)
                guard let size = (try? files.attributesOfItem(atPath: url.path))?[.size] as? Int, size <= CharacterLibrary.maxMovesBytes,
                      let text = try? String(contentsOf: url, encoding: .utf8) else { continue }
                byName[file] = text
            }
        }
        return CharacterLibrary.moves(in: Array(byName.keys)).compactMap { byName[$0] }
    }

    /// The name the chosen character's move is filed under.
    var choiceID: String {
        switch choice {
        case .builtIn(let name): return name
        case .file(let file): return CharacterLibrary.id(ofFile: file)
        }
    }

    /// The chosen character's pictures for the stage. A clip has none, and so no move.
    func stageArt() -> StageArt? {
        switch choice {
        case .builtIn(let name):
            guard let idle = CharacterArt.svg(named: name) else { return nil }
            let url = { (svg: String) in "data:image/svg+xml;base64,\(Data(svg.utf8).base64EncodedString())" }
            return StageArt(id: name, idle: url(idle), run: url(CharacterArt.svg(named: name, run: true) ?? idle))
        case .file(let file):
            guard let character = own().first(where: { $0.file == file }), let idle = picture(character.url) else { return nil }
            return StageArt(id: choiceID, idle: idle, run: character.run.flatMap(picture) ?? idle)
        }
    }

    /// Pictures for the stage of your characters filed under one of `ids` (the ones with a move): a show's cast.
    func stageCast(_ ids: Set<String>) -> [StageArt] {
        own().filter { !$0.isRun && ids.contains(CharacterLibrary.id(ofFile: $0.file)) }.compactMap { character in
            guard let idle = picture(character.url) else { return nil }
            return StageArt(id: CharacterLibrary.id(ofFile: character.file), idle: idle, run: character.run.flatMap(picture) ?? idle)
        }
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

    /// A file of yours, whole, unless it is gone, empty or too big.
    private func read(_ url: URL) -> (kind: CharacterKind, data: Data)? {
        guard let kind = CharacterLibrary.kind(ofFile: url.lastPathComponent),
              let size = (try? files.attributesOfItem(atPath: url.path))?[.size] as? Int, size > 0, size <= CharacterLibrary.maxBytes,
              let data = try? Data(contentsOf: url) else { return nil }
        return (kind, data)
    }

    /// A picture of yours as a data: URL; nil for a clip.
    private func picture(_ url: URL) -> String? {
        guard let (kind, data) = read(url) else { return nil }
        switch kind {
        case .svg: return "data:image/svg+xml;base64,\(data.base64EncodedString())"
        case .image(let mime): return "data:\(mime);base64,\(data.base64EncodedString())"
        case .video: return nil
        }
    }

    private func ownBody(_ file: String) -> String? {
        guard let character = own().first(where: { $0.file == file }), let (kind, data) = read(character.url) else { return nil }
        // An SVG is shown as an image, never as markup of the page: a picture file cannot run script here.
        if let url = picture(character.url) { return "<img alt=\"\" src=\"\(url)\">" }
        guard case .video(let mime) = kind else { return nil }
        return "<video autoplay loop muted playsinline src=\"data:\(mime);base64,\(data.base64EncodedString())\"></video>"
    }

    /// Where the chosen picture's head is, for its headphones: nil for a clip, or a picture with no head to find.
    func head(for choice: CharacterChoice) -> Head? {
        if case .file(let file) = choice, let character = own().first(where: { $0.file == file }), let (kind, data) = read(character.url) {
            if case .video = kind { return nil }
            return NSImage(data: data).flatMap(Headphones.head(of:))
        }
        // One of the app's own, or the one shown in place of a file that is gone.
        if case .builtIn(let name) = choice { return Headphones.builtIn[Cast.valid(name)] }
        return Headphones.builtIn[Cast.fallback]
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
