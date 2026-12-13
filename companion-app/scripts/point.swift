// Moves the pointer to a place on the screen as a person would, and clicks there when asked to. Used by the
// build's picture step only:  swift scripts/point.swift X Y [click]   (X, Y from the top left of the screen)
import CoreGraphics
import Foundation

let args = CommandLine.arguments
guard args.count >= 3, let x = Double(args[1]), let y = Double(args[2]) else { exit(2) }
let source = CGEventSource(stateID: .hidSystemState)
func send(_ type: CGEventType, _ at: CGPoint) {
    CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: at, mouseButton: .left)?.post(tap: .cghidEventTap)
    usleep(30_000)
}
// A short glide in: a pointer that only appears somewhere is not seen arriving.
for step in stride(from: 40.0, through: 0.0, by: -4.0) { send(.mouseMoved, CGPoint(x: x - step, y: y + step / 2)) }
if args.count > 3 {
    usleep(200_000)
    send(.leftMouseDown, CGPoint(x: x, y: y))
    send(.leftMouseUp, CGPoint(x: x, y: y))
}
