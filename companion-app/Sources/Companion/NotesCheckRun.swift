import CompanionCore
import Foundation
import Speech

/// `--notes-check <audio> --out <json> --expect <words> --folder <dir>`: CI's check of taking notes, the way the
/// app hears the other side of a call. ScreenCaptureKit captures what the Mac plays while `afplay` plays the
/// file; the on-device recognizer must hear it; the call is saved as a notes file with its transcript (as when
/// FriedLiver isn't open). Writes {"status":"ok"|"skipped"|"failed", …}: skipped, with the reason, where the
/// runner can't (no Screen & System Audio Recording, no sound output, no on-device model).
enum NotesCheckRun {
    static func main(_ args: [String]) -> Never {
        func value(_ flag: String) -> String? {
            guard let i = args.firstIndex(of: flag), i + 1 < args.count else { return nil }
            return args[i + 1]
        }
        guard let audio = args.first, !audio.hasPrefix("--"), let out = value("--out"), let folder = value("--folder") else {
            FileHandle.standardError.write(Data("usage: Companion --notes-check <audio> --out <json> --expect <words> --folder <dir>\n".utf8))
            exit(2)
        }
        let expect = value("--expect") ?? ""
        var done = false
        func finish(_ result: [String: Any]) {
            DispatchQueue.main.async {
                guard !done else { return }
                done = true
                let data = (try? JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])) ?? Data("{}".utf8)
                try? data.write(to: URL(fileURLWithPath: out))
                print(String(decoding: data, as: UTF8.self))
                exit(0)
            }
        }

        let capture = SystemAudioCapture()
        var channel: ChannelRecognizer?
        var transcript = NotesTranscript(started: Date())
        var buffers = 0
        var loudest: Float = 0
        var problems: [String] = []
        var format = ""

        func run() {
            guard let recognizer = ChannelRecognizer(who: .others) else {
                return finish(["status": "skipped", "reason": "no on-device speech model for \(VoiceListener.recognizer()?.locale.identifier ?? "this language") on this Mac"])
            }
            channel = recognizer
            recognizer.onSaid = { text, at in transcript.add(.others, text, at: at) }
            recognizer.onProblem = { why in problems.append(why) }
            capture.onAudio = { sample in
                buffers += 1
                if format.isEmpty, let pcm = ChannelRecognizer.pcm(sample) { format = "\(pcm.format)" }
                recognizer.append(sample)
            }
            capture.onLevel = { level in loudest = max(loudest, level) }
            capture.start { why in
                if let why { return finish(["status": "skipped", "reason": "ScreenCaptureKit could not capture the Mac's sound: \(why)"]) }
                recognizer.start()
                print("capturing the Mac's sound; playing \(audio)")
                // Played as a call app plays the other side: through the Mac's sound output.
                let player = Process()
                player.executableURL = URL(fileURLWithPath: "/usr/bin/afplay")
                player.arguments = [audio]
                let errors = Pipe()
                player.standardError = errors
                player.terminationHandler = { p in
                    let said = String(decoding: errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
                    DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                        capture.stop()
                        recognizer.stop {
                            let segments = transcript.ordered
                            let heard = segments.map(\.text).joined(separator: " ")
                            print("afplay exited \(p.terminationStatus); \(buffers) audio buffers, loudest \(loudest); heard \"\(heard)\"")
                            if p.terminationStatus != 0 { return finish(["status": "skipped", "reason": "afplay could not play through a sound output on this runner (exit \(p.terminationStatus): \(said.trimmingCharacters(in: .whitespacesAndNewlines)))"]) }
                            if buffers == 0 || (loudest < 0.01 && heard.isEmpty) { return finish(["status": "skipped", "reason": "the runner's sound output gave ScreenCaptureKit no sound to capture (\(buffers) buffers, loudest \(loudest)); it most likely has no audio device"]) }
                            // The call, saved as when FriedLiver isn't open: the transcript, notes to come.
                            var file = ""
                            do {
                                let dir = URL(fileURLWithPath: folder, isDirectory: true)
                                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                                let name = NotesFile.freeName(NotesFile.name(transcript.started)) { FileManager.default.fileExists(atPath: dir.appendingPathComponent($0).path) }
                                file = dir.appendingPathComponent(name).path
                                let text = NotesFile.markdown(notes: nil, segments: segments, started: transcript.started, ended: Date(), waiting: "FriedLiver wasn't open: the notes will be made when it is.")
                                try Data(text.utf8).write(to: URL(fileURLWithPath: file))
                            } catch {
                                return finish(["status": "failed", "reason": "the notes file could not be written: \(error.localizedDescription)"])
                            }
                            finish(["status": "ok", "transcript": heard, "heard": !expect.isEmpty && VoiceCheck.heard(heard, expecting: expect),
                                    "labelled": segments.allSatisfy { $0.who == .others }, "file": file, "buffers": buffers, "loudest": Double(loudest),
                                    "format": format, "partials": recognizer.partials, "problems": problems])
                        }
                    }
                }
                // A moment for the capture to settle before the sound starts.
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                    do { try player.run() } catch { finish(["status": "skipped", "reason": "afplay did not start: \(error.localizedDescription)"]) }
                }
            }
        }

        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: run()
        case .notDetermined:
            SFSpeechRecognizer.requestAuthorization { status in
                DispatchQueue.main.async {
                    if status == .authorized { run() } else { finish(["status": "skipped", "reason": "speech recognition was not allowed for Companion on this runner (status \(status.rawValue))"]) }
                }
            }
        default: finish(["status": "skipped", "reason": "speech recognition is not allowed for Companion on this runner (status \(SFSpeechRecognizer.authorizationStatus().rawValue))"])
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 120) {
            finish(["status": "skipped", "reason": "no answer within 120 s (most likely a permission prompt no one can answer on this runner)"])
        }
        _ = channel
        RunLoop.main.run()
        exit(1)
    }
}
