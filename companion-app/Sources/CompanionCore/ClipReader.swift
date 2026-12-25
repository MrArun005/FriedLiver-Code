import Foundation

/// A 16 kHz mono 16-bit WAV file's samples, -1 to 1 (CI's spoken clips).
public enum ClipReader {
    public struct Unreadable: Error {}
    public static func samples(_ file: URL) throws -> [Float] {
        let d = [UInt8](try Data(contentsOf: file))
        guard d.count > 44, String(decoding: d[0..<4], as: UTF8.self) == "RIFF" else { throw Unreadable() }
        var at = 12
        while at + 8 <= d.count {
            let size = Int(d[at + 4]) | Int(d[at + 5]) << 8 | Int(d[at + 6]) << 16 | Int(d[at + 7]) << 24
            if String(decoding: d[at..<(at + 4)], as: UTF8.self) == "data" {
                let end = min(d.count - 1, at + 8 + size)
                return stride(from: at + 8, to: end, by: 2).map { Float(Int16(bitPattern: UInt16(d[$0]) | UInt16(d[$0 + 1]) << 8)) / 32768 }
            }
            at += 8 + size + size % 2
        }
        throw Unreadable()
    }
}
