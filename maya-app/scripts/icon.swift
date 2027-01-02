// Draws Maya's icon (the orb of her window) in every size macOS asks for: icon.swift <folder.iconset>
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
    let orb = NSRect(x: s * 0.31, y: s * 0.31, width: s * 0.38, height: s * 0.38)
    NSGradient(starting: NSColor(white: 1, alpha: 1), ending: NSColor(white: 0.5, alpha: 1))!.draw(in: NSBezierPath(ovalIn: orb), relativeCenterPosition: NSPoint(x: -0.35, y: 0.4))
    let ring = NSBezierPath()
    ring.appendArc(withCenter: NSPoint(x: s / 2, y: s / 2), radius: s * 0.27, startAngle: 20, endAngle: 120)
    ring.lineWidth = max(1, s * 0.022)
    ring.lineCapStyle = .round
    NSColor(white: 0.95, alpha: 1).setStroke()
    ring.stroke()
    NSGraphicsContext.restoreGraphicsState()
    let name = "icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"
    try rep.representation(using: .png, properties: [:])!.write(to: out.appendingPathComponent(name))
}
