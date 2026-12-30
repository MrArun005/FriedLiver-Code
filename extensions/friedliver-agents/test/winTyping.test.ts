// Typing as keys on Windows (FlUi.Keyed in src/host/system.ts): the C# itself, compiled with Windows and UI Automation stood
// in for, so that what has the keyboard can be a password field, slow to say or impossible to tell. By PowerShell on
// Windows, by Mono where it is installed; skipped elsewhere.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PS, winPowerShell } from '../src/host/system';

const WIN = process.platform === 'win32';
const MONO = !WIN && spawnSync('mcs', ['--version']).status === 0 && spawnSync('mono', ['--version']).status === 0;

/** The source between two lines of it. */
function part(from: string, to: string): string {
  const a = PS.uiType.indexOf(from);
  const b = PS.uiType.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`the typing code changed shape: ${from}`);
  return PS.uiType.slice(a, b);
}

const source = () => `using System; using System.Diagnostics; using System.Globalization; using System.Runtime.InteropServices; using System.Text; using System.Windows.Automation;
namespace System.Windows.Automation {
  public class CacheRequest { public void Add(object o) { } public IDisposable Activate() { return new Off(); } class Off : IDisposable { public void Dispose() { } } }
  public class AutomationElement {
    public static readonly object IsPasswordProperty = new object();
    public struct Info { public bool IsPassword; }
    public class Now { public string ClassName = "xterm-helper-textarea"; } public Now Current = new Now();
    public Info Cached;
    /// By how many characters were typed: "password", "slow", "untold" or "flicker" from "From" on.
    public static AutomationElement FocusedElement { get {
      bool now = FlUi.Typed.Length >= FlUi.From;
      if (FlUi.How == "slow") System.Threading.Thread.Sleep(FlUi.Ms);
      if (now && FlUi.How == "untold") throw new COMException("no answer");
      if (now && FlUi.How == "none") return null;
      if (now && FlUi.How == "flicker" && FlUi.Asked++ % 2 == 0) throw new COMException("just gone");
      var e = new AutomationElement(); e.Cached.IsPassword = now && (FlUi.How == "password" || FlUi.How == "slow"); return e;
    } }
  }
}
public static class FlUi {
  public static StringBuilder Typed = new StringBuilder(); public static string How = ""; public static int From = 0, Asked = 0, Ms = 0;
  /// From so many characters on, no window has the keyboard, though the app still seems to be in front.
  static int Gone = 9999;
  static IntPtr KeyFocus() { return Typed.Length >= Gone ? IntPtr.Zero : new IntPtr(5); }
  static string Cls = "MozillaWindowClass"; static uint Owner = 1; static StringBuilder Sends = new StringBuilder();
  static string ClassOf(IntPtr h) { return Cls; }
  static int GetWindowLong(IntPtr h, int i) { return 0; }
  static uint GetWindowThreadProcessId(IntPtr h, out uint p) { p = Owner; return 1; }
  static bool Ours(int pid) { return true; }
  static bool TypeOne(char c) { if (Typed.Length != Lost) Typed.Append(c); else Lost = -1; return true; }
  /// The letter that never arrives, and what the field shows of the text: all of it, nothing, or its own way of writing it.
  static int Lost = -1; static string Shows = "";
  static string FieldText(AutomationElement e, out bool s) { s = false; return Shows == "nothing" ? "" : Shows == "rewritten" ? "PS> 1,234" : Shows == "row" ? "PS> " + Typed.ToString(0, Math.Min(Typed.Length, 6)) : "PS> " + Typed; }
  static void Caught(IntPtr h) { }
  static bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l) { Sends.Append("post " + h + " " + m.ToString("x") + " " + w.ToInt64().ToString("x") + ";"); if (m == 0x102 || w.ToInt64() == 0x0D && m == 0x100) Typed.Append((char)w.ToInt64()); return true; }
  static IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint ms, out IntPtr r) { r = IntPtr.Zero; if (m == 0x102) Typed.Append((char)w.ToInt64()); Sends.Append("send " + h + " " + m.ToString("x") + " " + w.ToInt64().ToString("x") + ";"); return new IntPtr(1); }
${part('  static bool Chromium(', '  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")]')}
  /// By which way it went: to the window itself, or as input for whatever has the keyboard.
  public static string Way(string cls, uint owner, string text, int gone) {
    Cls = cls; Owner = owner; Sends.Length = 0; Gone = gone;
    var got = Try("", 0, 0, text) + "|" + (Sends.Length == 0 ? "input" : Sends.ToString());
    Cls = "MozillaWindowClass"; Owner = 1; Gone = 9999;
    return got.Replace("\\r", "<cr>").Replace("\\n", "<lf>").Replace("\\u00e9", "<e9>");
  }
  /// A line whose field gives its first six characters alone, in a terminal.
  public static string Rows(string text, int lost) { KeyFirst = true; var got = Line(text, lost, "row"); KeyFirst = false; return got; }
  /// The same in a terminal: which of the two comes first.
  public static string InTerminal() { KeyFirst = Terminal(new AutomationElement()); var got = Way("Chrome_WidgetWin_1", 1, "h\\n", 9999); KeyFirst = false; return got; }
  static int Sent;
${part('  const string Untold', '  public static string Keys(')}
${part('  static int PasswordNow()', '  /// How many characters of the text went in')}
  public static string Try(string how, int from, int ms, string text) {
    How = how; From = from; Ms = ms; Asked = 0; Typed.Length = 0; Sent = 0;
    var why = Keyed(1, new IntPtr(5), text, 0);
    return how + "|" + Typed.ToString() + "|" + Sent + "|" + why;
  }
  /// A line and its Return: what was typed, how many went in, and why it stopped.
  public static string Line(string text, int lost, string shows) {
    How = ""; Typed.Length = 0; Sent = 0; Lost = lost; Shows = shows;
    var why = KeyedLine(1, new IntPtr(5), text, new AutomationElement(), shows == "nothing" ? "" : "PS> ");
    Lost = -1;
    return (Typed + "|" + Sent + "|" + why).Replace("\\n", "<lf>");
  }
  public static void Main() { foreach (var line in Lines()) Console.WriteLine(line); }
  public static string[] Lines() { return new string[] {
    Try("", 0, 0, "hello"), Try("password", 3, 0, "hello there"), Try("password", 0, 0, "hello"), Try("password", 3, 0, "hello\\n"), Try("untold", 2, 0, "hello there"), Try("none", 0, 0, "hello"),
    Try("flicker", 1, 0, "hello"), Try("slow", 3, 60, "hello there"), Try("slow", 99, 200, new string('x', 2000)),
    Way("Chrome_WidgetWin_1", 1, "h\\u00e9\\n", 9999), Way("Chrome_WidgetWin_1", 2, "h", 9999), Way("MozillaWindowClass", 1, "h", 9999), Way("Chrome_WidgetWin_1", 1, "hello", 2),
    Way("Chrome_RenderWidgetHostHWND", 1, "h", 9999), Way("Chrome_WidgetWin_1", 1, "hello", 0),
    Line("npm react\\n", -1, ""), Line("npm react\\n", 4, ""), Line("npm react\\n", 4, "nothing"), Line("1234\\n", -1, "rewritten"), Line("npm react", 4, ""), Line("a\\nb\\n", -1, ""), InTerminal(),
    Line("npm react\\n", -1, "row"), Rows("npm react\\n", -1)
  }; }
}
`;

function lines(): string[] {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-wintyping-'));
  try {
    const cs = path.join(dir, 't.cs');
    writeFileSync(cs, source());
    const run = (file: string, args: string[]) => {
      const r = spawnSync(file, args, { encoding: 'utf8', timeout: 100_000, windowsHide: true, env: { ...process.env, FL_CS: cs } });
      if (r.status !== 0) throw new Error(`${r.stdout}${r.stderr}`);
      return r.stdout;
    };
    const out = WIN
      ? run(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference = 'Stop'; Add-Type -IgnoreWarnings -TypeDefinition ([IO.File]::ReadAllText($env:FL_CS)); [FlUi]::Lines()"])
      : (run('mcs', ['-langversion:5', `-out:${path.join(dir, 't.exe')}`, cs]), run('mono', [path.join(dir, 't.exe')]));
    return out.trim().split(/\r?\n/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!WIN && !MONO)('typing as keys on Windows', () => {
  it('looks at what has the keyboard as it types, and stops where it is a password field or cannot be told', () => {
    expect(lines()).toEqual([
      '|hello|5|',
      // Asked before every eighth character, and before a Return.
      'password|hello th|8|a password field took the keyboard, so typing stopped after 8 characters',
      'password||0|secure',
      'password|hello|5|a password field took the keyboard, so typing stopped after 5 characters',
      'untold|hello th|8|what has the keyboard could not be told, so typing stopped after 8 characters',
      'none||0|what has the keyboard could not be told, so typing stopped after 0 characters',
      // What had it was just gone, and the next answer says.
      'flicker|hello|5|',
      // Slow to say, it is asked all the same.
      'slow|hello th|8|a password field took the keyboard, so typing stopped after 8 characters',
      'slow||0|the app takes too long to say what has the keyboard, so nothing was typed',
      // To the browser's own window, whatever has the keyboard by then: the character first, then the key down that finds it.
      '|h<e9><cr>|3||post 5 102 68;send 5 100 e7;send 5 101 e7;post 5 102 e9;send 5 100 e7;send 5 101 e7;post 5 100 d;post 5 101 d;',
      // A window of that kind that is another program's, and any other kind: as input, as before.
      '|h|1||input',
      '|h|1||input',
      // The keyboard is nowhere for a moment: a text that was addressed does not go on as input, which has no address.
      '|he|2|the keyboard left its window after 2 characters, so typing stopped|post 5 102 68;send 5 100 e7;send 5 101 e7;post 5 102 65;send 5 100 e7;send 5 101 e7;',
      // The window inside, which has the keyboard while the page is read.
      '|h|1||post 5 102 68;send 5 100 e7;send 5 101 e7;',
      // Nowhere from the start: nothing is typed.
      '||0|background|input',
      // Return runs a command: pressed once the line is seen whole, not when a letter of it was lost ("--template eact").
      'npm react<lf>|10|',
      'npm eact|9|the line did not all arrive in the field, so Return was not pressed',
      // A field that shows nothing cannot say, and one that writes it its own way lost nothing.
      'npm eact<lf>|10|',
      '1234<lf>|5|',
      // No Return, and lines of a document: as before.
      'npm eact|9|',
      'a<lf>b<lf>|4|',
      // A terminal drops a character that overtakes its key: there the key goes first, to the same window.
      '|h<cr>|2||send 5 100 e7;send 5 102 68;send 5 101 e7;post 5 100 d;post 5 101 d;',
      // Only its beginning shows: held in a field; what a terminal's field shows says nothing of what the shell has.
      'npm react|9|the line did not all arrive in the field, so Return was not pressed',
      'npm react<lf>|10|',
    ]);
  }, 120_000);
});
