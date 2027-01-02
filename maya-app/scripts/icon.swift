// Draws Maya's icon (her sign) in every size macOS asks for: icon.swift <folder.iconset>
import AppKit

let out = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
for (points, scale) in [(16, 1), (16, 2), (32, 1), (32, 2), (128, 1), (128, 2), (256, 1), (256, 2), (512, 1), (512, 2)] {
    let px = points * scale
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let s = CGFloat(px)
    let box = NSRect(x: s * 0.1, y: s * 0.1, width: s * 0.8, height: s * 0.8)
    let tile = NSBezierPath(roundedRect: box, xRadius: s * 0.18, yRadius: s * 0.18)
    NSGradient(starting: NSColor(white: 0.17, alpha: 1), ending: NSColor(white: 0.07, alpha: 1))!.draw(in: tile, angle: -90)
    // Her voice bars as an M (CompanionCore Orb.mark): top and bottom, from the top.
    let side = s * 0.42, wide = side * 0.125
    NSColor(white: 0.96, alpha: 1).setFill()
    for (i, m) in [(CGFloat(0), CGFloat(1)), (0.09, 0.53), (0.34, 0.78), (0.09, 0.53), (0, 1)].enumerated() {
        let bar = NSRect(x: s / 2 - side / 2 + CGFloat(i) * (side - wide) / 4, y: s / 2 + side / 2 - side * m.1 * 0.92 - side * 0.04, width: wide, height: side * 0.92 * (m.1 - m.0))
        NSBezierPath(roundedRect: bar, xRadius: wide / 2, yRadius: wide / 2).fill()
    }
    NSGraphicsContext.restoreGraphicsState()
    let name = "icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"
    try rep.representation(using: .png, properties: [:])!.write(to: out.appendingPathComponent(name))
}
