import AppKit

/// Where a picture's head is, in parts of the picture's square: x from the left, y from the top.
struct Head: Equatable {
    let x: CGFloat
    let y: CGFloat
    let r: CGFloat
}

/// The headphones it wears while music plays. Any picture can wear them: the head is found from the
/// picture's own outline, so a character of yours needs nothing said about it.
enum Headphones {
    private static let grid = 120

    /// The app's own characters, read off their drawings (which are 240 across): an arm held against the head
    /// or a hammer carried above it would mislead the search below.
    static let builtIn: [String: Head] = [
        "fox": (128, 116, 62), "owl": (128, 116, 58), "panda": (128, 118, 58), "bolt": (128, 114, 50),
        "jas": (128, 116, 60), "skip": (128, 114, 56), "smash": (128, 115, 58), "thunder": (128, 122, 56),
    ].mapValues { Head(x: $0.0 / 240, y: $0.1 / 240, r: $0.2 / 240) }

    /// The head is the ball at the top of the picture: from the first row wide enough to be a head and not
    /// an ear or an antenna, down to where it is as deep as it is half-wide. Nil for a picture with no
    /// outline to read (a photo that fills its square).
    static func head(of image: NSImage) -> Head? {
        let n = grid
        guard image.size.width > 0, image.size.height > 0,
              let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: n, pixelsHigh: n, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: n * 4, bitsPerPixel: 32),
              let context = NSGraphicsContext(bitmapImageRep: rep) else { return nil }
        // Drawn as the window shows it: whole, at the bottom, in the middle.
        let scale = min(CGFloat(n) / image.size.width, CGFloat(n) / image.size.height)
        let size = NSSize(width: image.size.width * scale, height: image.size.height * scale)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        image.draw(in: NSRect(x: (CGFloat(n) - size.width) / 2, y: 0, width: size.width, height: size.height))
        NSGraphicsContext.restoreGraphicsState()
        guard let pixels = rep.bitmapData else { return nil }

        // Arms, ears, antennae and whatever it holds up are thin beside a head: they are rubbed out first, so a
        // raised hand does not widen the head and a pair of ears does not lift it.
        var solid = [Bool](repeating: false, count: n * n)
        for i in 0..<n * n { solid[i] = pixels[i * 4 + 3] > 127 }
        let depth = distances(to: solid.map { !$0 }, side: n)
        let thin = (depth.max() ?? 0) * 0.4
        let reach = distances(to: depth.map { $0 < thin }.enumerated().map { !$0.element && solid[$0.offset] }, side: n, edge: false)
        for i in 0..<n * n where reach[i] > thin + 0.5 { solid[i] = false }

        // The longest solid stretch of each row, from the top row down.
        let runs: [(from: Int, to: Int)] = (0..<n).map { y in
            var best = (from: 0, to: 0), start = -1
            for x in 0...n {
                let here = x < n && solid[y * n + x]
                if here, start < 0 { start = x }
                if !here, start >= 0 {
                    if x - start > best.to - best.from { best = (start, x) }
                    start = -1
                }
            }
            return best
        }
        func width(_ y: Int) -> Int { runs[y].to - runs[y].from }

        guard let top = (0..<n).first(where: { width($0) >= n / 4 }) else { return nil }
        var bottom = top
        while bottom < n - 1, width(bottom) > 0, width(bottom) / 2 > bottom - top { bottom += 1 }
        let peak = (top...bottom).map(width).max() ?? 0
        guard peak > 0, peak < n * 9 / 10 else { return nil }
        let widest = (top...bottom).filter { Double(width($0)) >= Double(peak) * 0.97 }
        let middle = (widest[0] + widest[widest.count - 1]) / 2
        return Head(x: CGFloat(runs[middle].from + runs[middle].to) / 2 / CGFloat(n), y: CGFloat(middle) / CGFloat(n), r: CGFloat(peak) / 2 / CGFloat(n))
    }

    /// How far each cell of a square grid is from the nearest marked one, by two sweeps of straight and diagonal
    /// steps. With `edge`, what lies beyond the grid counts as marked.
    private static func distances(to marked: [Bool], side n: Int, edge: Bool = true) -> [Float] {
        let far = Float(4 * n), diagonal: Float = 1.4142
        var d = marked.map { $0 ? 0 : far }
        func at(_ x: Int, _ y: Int) -> Float { x < 0 || y < 0 || x >= n || y >= n ? (edge ? 0 : far) : d[y * n + x] }
        for y in 0..<n {
            for x in 0..<n {
                d[y * n + x] = min(d[y * n + x], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + diagonal, at(x + 1, y - 1) + diagonal)
            }
        }
        for y in (0..<n).reversed() {
            for x in (0..<n).reversed() {
                d[y * n + x] = min(d[y * n + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + diagonal, at(x - 1, y + 1) + diagonal)
            }
        }
        return d
    }

    /// The headphones for this head, drawn for a picture of this size: a band over the top, a cup at each side.
    static func layer(for head: Head, in size: CGSize) -> CALayer {
        let side = min(size.width, size.height)
        let centre = CGPoint(x: (size.width - side) / 2 + head.x * side, y: size.height - head.y * side) // a layer's y grows upward
        let r = head.r * side
        let line = max(1.5, side * 4 / 240)
        let ink = NSColor(calibratedRed: 0.17, green: 0.14, blue: 0.25, alpha: 1).cgColor

        let whole = CALayer()
        whole.frame = CGRect(origin: .zero, size: size)

        let arc = CGMutablePath()
        arc.addArc(center: centre, radius: r + r * 0.07, startAngle: .pi * 0.96, endAngle: .pi * 0.04, clockwise: true)
        for (width, colour) in [(r * 0.2 + 2 * line, ink), (r * 0.2, NSColor(calibratedWhite: 0.96, alpha: 1).cgColor)] {
            let band = CAShapeLayer()
            band.path = arc
            band.fillColor = nil
            band.strokeColor = colour
            band.lineWidth = width
            band.lineCap = .round
            whole.addSublayer(band)
        }
        for sign: CGFloat in [-1, 1] {
            let cup = CAShapeLayer()
            let box = CGRect(x: centre.x + sign * (r + r * 0.05) - r * 0.19, y: centre.y - r * 0.42, width: r * 0.38, height: r * 0.7)
            cup.path = CGPath(roundedRect: box, cornerWidth: r * 0.15, cornerHeight: r * 0.15, transform: nil)
            cup.fillColor = NSColor(calibratedRed: 0.31, green: 0.82, blue: 0.77, alpha: 1).cgColor
            cup.strokeColor = ink
            cup.lineWidth = line
            whole.addSublayer(cup)
        }
        return whole
    }

    /// They land on its head with a bounce, when the music starts.
    static func pop(_ layer: CALayer) {
        let drop = CASpringAnimation(keyPath: "transform.translation.y")
        drop.fromValue = layer.bounds.height * 0.2
        drop.toValue = 0
        drop.damping = 9
        drop.stiffness = 190
        drop.duration = drop.settlingDuration
        layer.add(drop, forKey: "pop")
    }

    /// The z's that drift up from its head while it sleeps; `still` is one z at rest, for less motion.
    static func snore(over head: Head?, in size: CGSize, still: Bool) -> CALayer {
        let side = min(size.width, size.height)
        let head = head ?? Head(x: 0.5, y: 0.45, r: 0.24) // a picture with no outline to read: about where a head is
        let r = head.r * side
        let letter = side * 0.075
        let line = max(1.5, side * 3 / 240)
        let from = CGPoint(x: (size.width - side) / 2 + head.x * side + r * 0.75, y: size.height - head.y * side + r * 0.75)
        let to = CGPoint(x: min(from.x + r * 0.55, size.width - letter), y: min(from.y + r * 0.9, size.height - letter))

        let whole = CALayer()
        whole.frame = CGRect(origin: .zero, size: size)
        let shape = CGMutablePath()
        shape.addLines(between: [CGPoint(x: -letter / 2, y: letter / 2), CGPoint(x: letter / 2, y: letter / 2), CGPoint(x: -letter / 2, y: -letter / 2), CGPoint(x: letter / 2, y: -letter / 2)])
        for index in 0..<(still ? 1 : 3) {
            let z = CALayer()
            for (width, colour) in [(line * 2.4, NSColor(calibratedRed: 0.17, green: 0.14, blue: 0.25, alpha: 1).cgColor), (line, NSColor(calibratedWhite: 0.96, alpha: 1).cgColor)] {
                let stroke = CAShapeLayer()
                stroke.path = shape
                stroke.fillColor = nil
                stroke.strokeColor = colour
                stroke.lineWidth = width
                stroke.lineCap = .round
                stroke.lineJoin = .round
                z.addSublayer(stroke)
            }
            z.position = still ? to : from
            if !still {
                z.opacity = 0 // unseen until its turn comes
                let rise = CABasicAnimation(keyPath: "position")
                rise.fromValue = from
                rise.toValue = to
                let grow = CABasicAnimation(keyPath: "transform.scale")
                grow.fromValue = 0.5
                grow.toValue = 1.15
                let fade = CAKeyframeAnimation(keyPath: "opacity")
                fade.values = [0, 1, 1, 0]
                fade.keyTimes = [0, 0.15, 0.7, 1]
                let all = CAAnimationGroup()
                all.animations = [rise, grow, fade]
                all.duration = 2.7
                all.repeatCount = .infinity
                all.beginTime = CACurrentMediaTime() + Double(index) * 0.9 // one after another
                z.add(all, forKey: "snore")
            }
            whole.addSublayer(z)
        }
        return whole
    }
}
