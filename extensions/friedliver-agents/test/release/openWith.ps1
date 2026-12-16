# Windows, after FriedLiver is installed: an editor that registers for .txt files makes Windows ask "How do you want to
# open this file?" the next time one is opened (ci.yml runs its tasks before VS Code is installed for the same reason).
# A person answers it once; so does this, the way a person would: a .txt file is opened, and if Windows asks, Notepad
# is chosen for good ("Always"). What Windows asked and what was chosen go to the log, with screenshots.
#   powershell -File openWith.ps1 <folder for screenshots>
param([Parameter(Mandatory = $true)][string]$Shots)
$ErrorActionPreference = 'Stop'
# Whatever fails, the question is not left on screen for the suites to meet.
trap { Get-Process -Name OpenWith -ErrorAction SilentlyContinue | Stop-Process -Force; break }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
New-Item -ItemType Directory -Force -Path $Shots | Out-Null

function Shot([string]$name) {
  $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
  $bmp.Save((Join-Path $Shots "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

$A = [System.Windows.Automation.AutomationElement]
$T = [System.Windows.Automation.TreeScope]
function Named($in, [string]$name, $type) {
  $c = New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, $name)
  if ($type) { $c = New-Object System.Windows.Automation.AndCondition($c, (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, $type))) }
  return $in.FindFirst($T::Descendants, $c)
}
function Press($e) {
  $p = $null
  if ($e.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) { $p.Select(); return }
  if ($e.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) { $p.Toggle(); return }
  if ($e.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke(); return }
  throw "cannot press '$($e.Current.Name)'"
}

$file = Join-Path $env:RUNNER_TEMP 'first-open.txt'
Set-Content -Path $file -Value 'The first .txt file opened after installing FriedLiver.'
Get-Process -Name notepad, OpenWith -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process -FilePath $file
$asked = $null
$notepad = $null
$deadline = (Get-Date).AddSeconds(30)
do {
  Start-Sleep -Milliseconds 500
  $asked = Get-Process -Name OpenWith -ErrorAction SilentlyContinue | Select-Object -First 1
  $notepad = Get-Process -Name notepad -ErrorAction SilentlyContinue | Select-Object -First 1
} until ($asked -or $notepad -or (Get-Date) -gt $deadline)
if (-not $asked) {
  Write-Output "Windows did not ask how to open .txt files; it opened them in: $(if ($notepad) { 'Notepad' } else { 'nothing within 30 s' })"
  Get-Process -Name notepad -ErrorAction SilentlyContinue | Stop-Process -Force
  exit 0
}
Start-Sleep -Seconds 2
Shot 'windows-asks-how-to-open-txt'
# The question's window: "Select an app to open this .txt file" (Windows 11 and Server 2025) or "How do you want to
# open this file?"; its owner process is not always OpenWith itself. (PowerShell names ignore case: no $t beside $T.)
$window = $null
for ($i = 0; $i -lt 20 -and -not $window; $i++) {
  $tops = $A::RootElement.FindAll($T::Children, [System.Windows.Automation.Condition]::TrueCondition)
  $window = $tops | Where-Object { $_.Current.ProcessId -eq $asked.Id -or $_.Current.Name -match 'open this|want to open' } | Select-Object -First 1
  if (-not $window) {
    # A XAML dialog can sit one level down.
    foreach ($top in $tops) {
      $hit = $top.FindFirst($T::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'Just once')))
      if ($hit) { $window = $top; break }
    }
  }
  if (-not $window) { Start-Sleep -Milliseconds 500 }
}
if (-not $window) {
  # Not among the desktop's windows in UI Automation: the window in front, which the question is, by its handle.
  Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlFront { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); }'
  $front = [FlFront]::GetForegroundWindow()
  if ($front -ne [IntPtr]::Zero) {
    $el = $A::FromHandle($front)
    if ($el -and $el.FindFirst($T::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'Always')))) { $window = $el }
    Write-Output ("  in front: pid {0} '{1}'" -f $el.Current.ProcessId, $el.Current.Name)
  }
}
if (-not $window) {
  foreach ($top in $tops) { Write-Output ("  top-level: pid {0} '{1}'" -f $top.Current.ProcessId, $top.Current.Name) }
  Get-Process -Name OpenWith -ErrorAction SilentlyContinue | Stop-Process -Force
  throw 'the "How do you want to open" window could not be read'
}
Write-Output "::notice title=Windows asked after the install::$($window.Current.Name)"
foreach ($e in $window.FindAll($T::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
  if ($e.Current.Name) { Write-Output ("  {0} '{1}'" -f $e.Current.ControlType.ProgrammaticName, $e.Current.Name) }
}
$choice = Named $window 'Notepad' ([System.Windows.Automation.ControlType]::ListItem)
if (-not $choice) { $choice = Named $window 'Notepad' $null }
if (-not $choice) { Get-Process -Name OpenWith -ErrorAction SilentlyContinue | Stop-Process -Force; throw 'Notepad is not offered' }
Press $choice
Start-Sleep -Milliseconds 500
$always = Named $window 'Always' ([System.Windows.Automation.ControlType]::Button)
if ($always) {
  Press $always
} else {
  # The older dialog: "Always use this app to open .txt files", then OK.
  $box = $window.FindAll($T::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::CheckBox))) | Where-Object { $_.Current.Name -like 'Always use this app*' } | Select-Object -First 1
  if ($box) {
    $toggle = $null
    if ($box.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle) -and $toggle.Current.ToggleState -ne 'On') { $toggle.Toggle() }
  }
  $ok = Named $window 'OK' ([System.Windows.Automation.ControlType]::Button)
  if (-not $ok) { throw 'neither "Always" nor "OK" is offered' }
  Press $ok
}
$deadline = (Get-Date).AddSeconds(20)
do { Start-Sleep -Milliseconds 500; $notepad = Get-Process -Name notepad -ErrorAction SilentlyContinue | Select-Object -First 1 } until ($notepad -or (Get-Date) -gt $deadline)
Shot 'answered-notepad-always'
if (-not $notepad) { throw 'Notepad did not open after it was chosen' }
Write-Output 'Answered as a person would: .txt files open in Notepad, always.'
Get-Process -Name notepad -ErrorAction SilentlyContinue | Stop-Process -Force
# Asked again? Then the answer did not stick: the suites would meet it, so say so here.
Start-Process -FilePath $file
Start-Sleep -Seconds 6
$again = Get-Process -Name OpenWith -ErrorAction SilentlyContinue
Shot 'second-open'
Get-Process -Name notepad, OpenWith -ErrorAction SilentlyContinue | Stop-Process -Force
if ($again) { throw 'Windows asked again how to open .txt files' }
