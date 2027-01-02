// friedliver-brain: Apple's own on-device model (macOS 26 with Apple Intelligence on) says a small request again as one
// of the commands FriedLiver does at once ("it's way too loud in here" is "turn the volume down"). It does nothing
// itself: what it says is checked against the person's own words (src/shared/smallBrain.ts) before anything is done.
// Nothing leaves the Mac.
//
// JSON lines. It says first {"ready":true} or {"ready":false,"why":"…"}; then {"id":1,"text":"…"} in gives
// {"id":1,"said":"…"} out ("none" when it is no such command). It ends when its input ends.
import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

func say(_ o: [String: Any]) {
	guard let d = try? JSONSerialization.data(withJSONObject: o) else { return }
	FileHandle.standardOutput.write(d + Data([10]))
}

func asked() -> (id: Int, text: String)? {
	while let line = readLine() {
		guard line.utf8.count <= 4000, let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
			let id = o["id"] as? Int, let text = o["text"] as? String else { continue }
		return (id, text)
	}
	return nil
}

/// `--guest`: the other side of a demo of Maya (maya-app Guest.swift). What it says is spoken to the room; only a plain
/// question of it ever reaches her.
let guest = CommandLine.arguments.contains("--guest")
let instructions = guest ? """
You are a friendly man who is trying out Maya, a voice helper on his Mac, for the first time. You are told what he asked and what Maya said.
For REACTION say one warm, natural spoken reaction to it, at most 10 words, no question, no request.
For QUESTION say one short curious question to Maya about what she said, at most 12 words, starting with what, why, how, when or which. Never ask her to do anything.
Answer with the spoken words only.
""" : """
You turn what a person says to their Mac into ONE command from this list, or the word none. Answer with the command only.
turn the volume up | turn the volume down | set the volume to NUMBER | mute | unmute
turn the brightness up | turn the brightness down
pause | play | next song | previous song
turn on dark mode | turn off dark mode | turn on wifi | turn off wifi
open APP | open PAGE settings | open my downloads folder | open my documents folder
minimize this window | maximize this window | move this window to the left | move this window to the right
scroll down | scroll up | next tab | previous tab | new tab | zoom in | zoom out | go back | refresh
APP and PAGE are words the person said. If the request needs more than one step, asks a question, names a file, a person or a website's content, or is not in the list, answer none.
Examples:
it's way too loud in here -> turn the volume down
I can barely hear this -> turn the volume up
my eyes hurt, this screen is so bright -> turn the brightness down
get me into spotify -> open spotify
I want to see my bluetooth stuff -> open bluetooth settings
bring up chrome and find flights to Delhi -> none
tell Sam I am late -> none
"""

#if canImport(FoundationModels)
@available(macOS 26.0, *)
func serve() async {
	guard case .available = SystemLanguageModel.default.availability else {
		say(["ready": false, "why": "\(SystemLanguageModel.default.availability)"])
		return
	}
	// One session to a request, so that nothing said before colours it; the next one is made ready meanwhile.
	func fresh() -> LanguageModelSession {
		let s = LanguageModelSession(instructions: instructions)
		s.prewarm()
		return s
	}
	var next = fresh()
	say(["ready": true])
	while let q = asked() {
		let now = next
		do {
			let r = try await now.respond(to: q.text, options: GenerationOptions(sampling: guest ? nil : .greedy, maximumResponseTokens: guest ? 40 : 24))
			say(["id": q.id, "said": r.content])
		} catch {
			say(["id": q.id, "said": "none"])
		}
		next = fresh()
	}
}
#endif

#if canImport(FoundationModels)
if #available(macOS 26.0, *) {
	await serve()
	exit(0)
}
#endif
say(["ready": false, "why": "macOS 26 or later is needed"])
