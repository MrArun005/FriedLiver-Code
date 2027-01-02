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

/** The colour the screen has at a point, [r, g, b]: whether a window is not only there but painted. */
module.exports.colour = (x, y) => {
  if (process.platform === 'linux') return /\((\d+),(\d+),(\d+)/.exec(execFileSync('import', ['-window', 'root', '-crop', `1x1+${x}+${y}`, '-depth', '8', 'txt:-'], { encoding: 'utf8' })).slice(1).map(Number);
  const koffi = require('koffi');
  gdi ??= [koffi.load('user32.dll').func('void *__stdcall GetDC(void *w)'), koffi.load('gdi32.dll').func('uint32_t __stdcall GetPixel(void *dc, int x, int y)')];
  const c = gdi[1](gdi[0](null), x, y);
  return [c & 255, (c >> 8) & 255, (c >> 16) & 255];
};
let gdi;
