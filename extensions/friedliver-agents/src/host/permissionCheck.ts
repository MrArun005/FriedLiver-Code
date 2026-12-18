// Asks the OS which permissions FriedLiver has (the setup screen, shared/setup.ts). Read-only: nothing here asks the
// person or changes a setting. macOS: one fixed JavaScript-for-Automation script through osascript, which macOS
// attributes to the editor that started it, as it does the system_ui_* helper. Windows: the microphone privacy
// switches in the registry (UI Automation needs no permission). Fixed programs and text, as in system.ts.
import { jxa, powershell, spawnRunner, systemPlatform, type Exec, type Runner } from './system';
import { controlPlatform } from './controlPlatform';
import { parseChecker, setupRows, type SetupPlatform, type SetupView } from '../shared/setup';

/**
 * macOS: Accessibility (AXIsProcessTrusted, never the prompting variant), Screen Recording (CGPreflightScreenCaptureAccess;
 * where the bridge lacks it, whether another app's window title can be seen, which macOS hides without it), and the
 * microphone and speech authorisation statuses (3 = authorised; 0 = not asked yet counts as missing).
 */
export const MAC_CHECK = `ObjC.import('AppKit'); ObjC.import('ApplicationServices'); ObjC.import('CoreGraphics'); ObjC.import('AVFoundation');
const out = {};
try { out.accessibility = $.AXIsProcessTrusted() ? 'granted' : 'missing'; } catch (e) { out.accessibility = 'unknown'; }
try {
  if (typeof $.CGPreflightScreenCaptureAccess !== 'function') throw new Error('no preflight');
  out.screen = $.CGPreflightScreenCaptureAccess() ? 'granted' : 'missing';
} catch (e) {
  try {
    const me = $.NSProcessInfo.processInfo.processIdentifier;
    const ws = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, $.kCGNullWindowID))) || [];
    const others = ws.filter((w) => w.kCGWindowOwnerPID !== me && w.kCGWindowOwnerName !== 'Window Server');
    out.screen = others.length ? (others.some((w) => !!w.kCGWindowName) ? 'granted' : 'missing') : 'unknown';
  } catch (e2) { out.screen = 'unknown'; }
}
const why = [];
// The bridge does not always load AVFoundation's classes from ObjC.import: load the framework and look the class up.
let AVCD = $.AVCaptureDevice;
try {
  if (!AVCD || AVCD.isNil && AVCD.isNil()) {
    $.NSBundle.bundleWithPath('/System/Library/Frameworks/AVFoundation.framework').load;
    AVCD = $.NSClassFromString('AVCaptureDevice');
  }
} catch (e) { why.push(String(e)); }
// AVMediaTypeAudio is the string "soun"; the bridge may not export the constant, so the literal is tried too.
for (const media of [() => $.AVMediaTypeAudio, () => $('soun'), () => 'soun']) {
  try {
    const m = media();
    if (m === undefined || m === null) continue;
    out.microphone = Number(AVCD.authorizationStatusForMediaType(m)) === 3 ? 'granted' : 'missing';
    break;
  } catch (e) { why.push(String(e)); }
}
if (!out.microphone) { out.microphone = 'unknown'; out.why = why.join('; ').slice(0, 300); }
try { ObjC.import('Speech'); out.speech = Number($.SFSpeechRecognizer.authorizationStatus) === 3 ? 'granted' : 'missing'; } catch (e) { out.speech = 'unknown'; }
JSON.stringify(out);`;

/**
 * Windows: the microphone is off for this app when any of the switches Settings → Privacy → Microphone writes says
 * Deny: the device for everyone (HKLM), for this user (HKCU), or for desktop apps (HKCU …\\NonPackaged).
 * UI Automation needs no permission, but it can still fail (a broken install, a locked desktop, a policy): a self-test
 * on a harmless window, the taskbar, read through the same API system_ui_* uses (its name and its children; nothing
 * is pressed, focused or typed). Without a taskbar (Explorer not running), any top-level window will do.
 */
export const WIN_CHECK = String.raw`$base = 'Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone'
function V($k) { try { (Get-ItemProperty -LiteralPath $k -Name Value -ErrorAction Stop).Value } catch { $null } }
$vals = @((V "HKLM:\$base"), (V "HKCU:\$base"), (V "HKCU:\$base\NonPackaged"))
$mic = if ($vals -contains 'Deny') { 'missing' } else { 'granted' }
$uia = 'missing'; $seen = ''
try {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $A = [System.Windows.Automation.AutomationElement]; $all = [System.Windows.Automation.Condition]::TrueCondition
  $root = $A::RootElement
  $bar = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, (New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty, 'Shell_TrayWnd')))
  if ($bar -ne $null) {
    $kids = $bar.FindAll([System.Windows.Automation.TreeScope]::Children, $all)
    $seen = 'taskbar "' + $bar.Current.Name + '" with ' + $kids.Count + ' parts'
    if ($kids.Count -gt 0) { $uia = 'granted' }
  } else {
    $wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $all)
    $seen = '' + $wins.Count + ' top-level windows, no taskbar'
    if ($wins.Count -gt 0) { $uia = 'granted' }
  }
} catch { $seen = 'UI Automation failed: ' + $_.Exception.Message }
[Console]::Out.Write((@{ microphone = $mic; uia = $uia; uiaSeen = $seen } | ConvertTo-Json -Compress))`;

export function checkExec(platform: 'mac' | 'win'): Exec {
  return platform === 'mac' ? { ...jxa(MAC_CHECK), timeoutMs: 10_000 } : { ...powershell(WIN_CHECK), timeoutMs: 20_000 };
}

/** What the OS says now. On Linux (and anything else), no rows: there is nothing to grant (X11), or no app control. */
export async function checkPermissions(opts: { platform?: NodeJS.Platform; run?: Runner; now?: () => number } = {}): Promise<SetupView> {
  const p = systemPlatform(opts.platform);
  const platform: SetupPlatform = p ?? 'other';
  const at = (opts.now ?? Date.now)();
  if (!p) return { platform, rows: [], at, ...(controlPlatform(opts.platform) === 'linux' ? { linuxControl: true } : {}) };
  const run = opts.run ?? spawnRunner(p);
  const r = await run(checkExec(p), new AbortController().signal).catch(() => ({ code: 1, stdout: '', stderr: '' }));
  return { platform, rows: setupRows(platform, parseChecker(r.stdout)), at };
}
