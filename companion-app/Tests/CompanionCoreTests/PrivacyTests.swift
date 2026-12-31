import Foundation
import XCTest

/// No sound for Apple's servers: every speech request the app makes requires the recognition on this Mac, always and not
/// only "if supported", and nothing else of the app's sends sound anywhere (docs/VOICE.md, Privacy).
final class PrivacyTests: XCTestCase {
    func testEveryRecognitionIsOnThisMac() throws {
        let sources = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../Sources/Companion").standardizedFileURL
        var requests = 0
        for file in try FileManager.default.contentsOfDirectory(at: sources, includingPropertiesForKeys: nil) where file.pathExtension == "swift" {
            let lines = try String(contentsOf: file, encoding: .utf8).components(separatedBy: "\n")
            for (i, line) in lines.enumerated() where line.range(of: "= SFSpeech(AudioBuffer|URL)RecognitionRequest\\(", options: .regularExpression) != nil {
                requests += 1
                let indent = line.prefix { $0 == " " }
                let next = lines[(i + 1)...].prefix(8)
                XCTAssertTrue(next.contains { $0.hasPrefix(indent) && $0.dropFirst(indent.count).range(of: "^\\w+\\.requiresOnDeviceRecognition = true", options: .regularExpression) != nil }, "\(file.lastPathComponent):\(i + 1)")
            }
            XCTAssertFalse(lines.contains { $0.contains("requiresOnDeviceRecognition = false") }, file.lastPathComponent)
        }
        XCTAssertGreaterThanOrEqual(requests, 5)
    }
}
