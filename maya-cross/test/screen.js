// A picture of the whole screen, as the person sees it: ImageMagick on Linux, .NET on Windows.
const { execFileSync } = require('child_process');

module.exports = function picture(file) {
  if (process.platform === 'linux') return execFileSync('import', ['-window', 'root', file]);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $p = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    [System.Drawing.Graphics]::FromImage($p).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $p.Save($env:TO)`], { env: { ...process.env, TO: file } });
};
