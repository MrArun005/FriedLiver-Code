// friedliver-office: LibreOffice's own Python, run from its library, for system_document (src/host/office.ts).
// macOS lets only LibreOffice start the Python program inside it, and ends it at once for anyone else. A program of its
// own, so that the helpers macOS lets read the screen or use controls never load another app's code.
//
//   friedliver-office - <file>      (the script on standard input, as python takes it)
import Foundation

let office = "/Applications/LibreOffice.app/Contents"
let python = "\(office)/Frameworks/LibreOfficePython.framework/Versions/Current"
for (name, value) in [
    "PYTHONHOME": python, "PYTHONPATH": "\(office)/Resources:\(office)/Frameworks",
    "UNO_PATH": "\(office)/MacOS", "URE_BOOTSTRAP": "vnd.sun.star.pathname:\(office)/Resources/fundamentalrc",
] { setenv(name, value, 1) }
guard let library = dlopen("\(python)/LibreOfficePython", RTLD_NOW | RTLD_GLOBAL), let main = dlsym(library, "Py_BytesMain") else {
    fputs("LibreOffice's Python did not load: \(String(cString: dlerror()))\n", stderr)
    exit(3)
}
typealias Main = @convention(c) (Int32, UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>) -> Int32
var words: [UnsafeMutablePointer<CChar>?] = CommandLine.arguments.map { strdup($0) } + [nil]
exit(words.withUnsafeMutableBufferPointer { unsafeBitCast(main, to: Main.self)(Int32(CommandLine.arguments.count), $0.baseAddress!) })
