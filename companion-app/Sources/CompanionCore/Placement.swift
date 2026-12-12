import CoreGraphics
import Foundation

/// Where the character is: peeking from the bottom edge until you touch it, then wherever you left it.
public enum Placement: Equatable {
    case peek
    case placed(CGPoint)
}

public enum Geometry {
    /// The share of the character that shows while it peeks.
    public static let peekVisible: CGFloat = 0.45
    /// How far along the bottom edge it peeks, from the left.
    public static let peekAlong: CGFloat = 0.82

    /// The window's origin while peeking: its top part above the bottom of `screen`, the rest below it.
    public static func peekOrigin(screen: CGRect, size: CGSize) -> CGPoint {
        let x = screen.minX + (screen.width - size.width) * peekAlong
        let y = screen.minY - size.height * (1 - peekVisible)
        return CGPoint(x: x.rounded(), y: y.rounded())
    }

    /// Straight up from where it peeks, whole: where a click brings it.
    public static func risenOrigin(screen: CGRect, size: CGSize) -> CGPoint {
        CGPoint(x: peekOrigin(screen: screen, size: size).x, y: (screen.minY + 12).rounded())
    }

    /// `origin` moved the least that keeps the whole character on `screen`: it stays where you drop it,
    /// anywhere, but never mostly off the edge where it could not be reached.
    public static func clamp(_ origin: CGPoint, size: CGSize, to screen: CGRect) -> CGPoint {
        let x = min(max(origin.x, screen.minX), max(screen.minX, screen.maxX - size.width))
        let y = min(max(origin.y, screen.minY), max(screen.minY, screen.maxY - size.height))
        return CGPoint(x: x, y: y)
    }

    /// A drag, not a click, once the pointer has moved this far.
    public static func isDrag(from start: CGPoint, to now: CGPoint, slop: CGFloat = 4) -> Bool {
        abs(now.x - start.x) > slop || abs(now.y - start.y) > slop
    }
}
