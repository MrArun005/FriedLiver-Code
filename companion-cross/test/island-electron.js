// Run with electron test/island-electron.js. Exercise the real renderer and preload without starting voice or the editor.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const island = require('../src/island.js');

async function check() {
  const ready = { mode: 'ready', label: 'Say “Maya”' };
  ipcMain.handle('island:state', () => ready);
  const sent = [];
  // As main.js answers a send (preload's ipcRenderer.invoke): true, it was taken.
  ipcMain.handle('island:send', (_, text) => { sent.push(text); return true; });
  const win = new BrowserWindow({
    width: island.WIDTH, height: island.HEIGHT, frame: false, show: false,
    webPreferences: { preload: path.join(__dirname, '../src/preload-island.js'), sandbox: true, contextIsolation: true },
  });
  const page = win.webContents;
  await win.loadFile(path.join(__dirname, '../src/island.html'));
  const run = script => page.executeJavaScript(script);
  const visible = id => run(`document.getElementById('${id}').offsetWidth > 0`);
  const update = async state => {
    page.send('island:state', state);
    await run('Promise.resolve()');
  };
  const hover = () => run("document.getElementById('cap').dispatchEvent(new MouseEvent('mouseenter'))");

  // The shared look and the bundled font load under the page's policy.
  assert.equal(await run("document.fonts.load('14px Geist').then((f) => f.length > 0 && getComputedStyle(document.getElementById('cap')).height)"), '32px');
  await hover();
  await run("ask.focus(); ask.value = 'discard'; ask.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))");
  assert.equal(await visible('box'), false, 'Escape collapses the field even while hovered');
  await hover();
  assert.equal(await run('ask.value'), '');
  await run("ask.focus(); ask.value = 'discard'; x.click()");
  await hover();
  assert.equal(await run('ask.value'), '', 'closing discards the draft');

  await update({ mode: 'working', label: 'Working' });
  await run("orb.click(); ask.value = 'keep this draft'");
  await update({ mode: 'working', label: 'Still working' });
  assert.equal(await visible('box'), true, 'late progress does not close the follow-up');
  await update({ mode: 'waiting', label: 'Confirm request', open: true });
  assert.equal(await visible('box'), false);
  assert.equal(await run("document.body.classList.contains('chip') && label.textContent"), 'Confirm request');
  await run("{ const r = chip.getBoundingClientRect(); cap.dispatchEvent(new MouseEvent('mouseenter', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); }");
  assert.equal(await visible('box'), false, 'the pointer coming onto the request does not bring the box back');
  // The tallest card, with the box under it, stays inside the window.
  await update({ mode: 'waiting', label: `Claude needs you: ${'Run npm install and then npm test in the shop folder '.repeat(4)}`, open: true, act: 'Answer' });
  await run("document.body.classList.add('boxed')");
  assert.ok(await run('box.getBoundingClientRect().bottom + 28 <= innerHeight && document.documentElement.scrollHeight <= innerHeight'), 'nothing is cut');
  assert.equal(await run("document.getElementById('who').textContent"), 'Claude needs you');
  await update(ready);
  await hover();
  assert.equal(await run('ask.value'), 'keep this draft');
  await run('ask.focus(); box.requestSubmit(); box.requestSubmit()');
  assert.deepEqual(sent, ['keep this draft'], 'send only once');
  win.destroy();
}

app.whenReady().then(check).then(() => {
  console.log('Maya renderer checks passed');
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
