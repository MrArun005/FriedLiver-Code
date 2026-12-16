#!/usr/bin/env node
// What a new person sees in the FriedLiver Agents panel on the first launch, on an INSTALLED FriedLiver: a fresh
// profile each time, and three cases, each screenshotted and checked for an empty panel:
//   restricted  a new, empty folder: VS Code opens it in Restricted Mode without asking (it prompts only for a folder
//               with files), and the panel must say "Trust this folder to use agents" (shared/restricted.ts)
//   no-folder   the app started with no folder
//   trusted     the same folder trusted as a person does it: the panel's "Trust this folder…", then Trust in the
//               editor's Workspace Trust page; FriedLiver restarts in full, no agent signed in
// Checked as the window opens, before anything is clicked: the panel is empty when no FriedLiver webview shows any
// text (in v1.142.0-21 the Restricted Mode case showed upstream's blank chat container in the right side bar).
//
//   node scripts/first-run-shots.mjs --app <FriedLiver.app | FriedLiver.exe | /usr/share/friedliver/friedliver> --out shots
//
// Output: <out>/<case>-1-start.png (as it opens), <out>/<case>-2-agents.png (the Agents view shown), report.json.
// Exits 1 when a case's panel is empty or its prompt never showed.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { values } = parseArgs({ options: { app: { type: 'string' }, out: { type: 'string', default: 'first-run-shots' } } });
if (!values.app) {
	console.error('usage: node scripts/first-run-shots.mjs --app <installed FriedLiver> --out <dir>');
	process.exit(2);
}
const { _electron: electron } = createRequire(path.join(ROOT, 'extensions/friedliver-agents/package.json'))('playwright');
const out = path.resolve(values.out);
fs.mkdirSync(out, { recursive: true });
const RESTRICTED_TITLE = 'Trust this folder to use agents';

function executable(app) {
	if (!app.endsWith('.app')) return app;
	const name = execFileSync('plutil', ['-extract', 'CFBundleExecutable', 'raw', path.join(app, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim();
	return path.join(app, 'Contents', 'MacOS', name);
}

/** The text of every FriedLiver webview in the window (the inner frame of each webview holds the page). */
async function webviews(win) {
	const found = [];
	for (const frame of win.frames()) {
		const page = await frame.evaluate(() => {
			const b = document.body;
			if (!b || !b.dataset.surface) return null;
			return { surface: b.dataset.surface, view: b.dataset.view || '', text: (b.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 400) };
		}).catch(() => null);
		if (page) found.push(page);
	}
	return found;
}

/** Which views show in the side bars, by their pane titles. */
const shownViews = (win) => win.evaluate(() => [...document.querySelectorAll('.part.sidebar, .part.auxiliarybar')]
	.filter((p) => p.offsetWidth > 0 && p.offsetHeight > 0)
	.map((p) => `${p.classList.contains('auxiliarybar') ? 'secondary' : 'primary'}: ${[...p.querySelectorAll('.composite.title h2, .pane-header .title')].map((h) => h.textContent.trim()).filter(Boolean).join(' / ')}`));

async function run(name, { folder, trust }) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flfr-'));
	const user = path.join(dir, 'data', 'User');
	fs.mkdirSync(user, { recursive: true });
	// A first launch: nothing but no update check.
	fs.writeFileSync(path.join(user, 'settings.json'), JSON.stringify({ 'window.dialogStyle': 'custom', 'update.mode': 'none', 'friedliver.update.mode': 'off', 'telemetry.telemetryLevel': 'off' }, null, 2));
	fs.writeFileSync(path.join(user, 'keybindings.json'), JSON.stringify([{ key: 'ctrl+alt+shift+a', command: 'workbench.view.extension.friedliver' }], null, 2));
	const ws = path.join(dir, 'new-project');
	if (folder) fs.mkdirSync(ws);
	const report = { case: name, problems: [] };
	const app = await electron.launch({
		executablePath: executable(path.resolve(values.app)),
		args: [
			...(folder ? [ws] : []),
			`--user-data-dir=${path.join(dir, 'data')}`,
			`--extensions-dir=${path.join(dir, 'ext')}`,
			'--use-mock-keychain', '--password-store=basic',
			...(process.platform === 'linux' ? ['--no-sandbox'] : []),
		],
		timeout: 120_000,
	});
	try {
		const win = await app.firstWindow({ timeout: 120_000 });
		await app.evaluate(({ BrowserWindow }) => {
			const b = BrowserWindow.getAllWindows()[0];
			b.setContentSize(1440, 900);
			b.center();
		});
		await win.setViewportSize({ width: 1440, height: 900 });
		await win.waitForSelector('.monaco-workbench', { timeout: 120_000 });
		await win.waitForTimeout(12_000);
		await win.screenshot({ path: path.join(out, `${name}-1-start.png`) });
		report.start = { views: await shownViews(win), webviews: await webviews(win) };
		if (trust) {
			// The Restricted Mode page's button opens the editor's Workspace Trust page; its Trust button trusts the folder.
			let clicked = false;
			for (const frame of win.frames()) {
				const b = frame.locator('button', { hasText: 'Trust this folder' });
				if (await b.count().catch(() => 0)) { await b.first().click(); clicked = true; break; }
			}
			if (!clicked) throw new Error('no "Trust this folder…" button in the panel');
			await win.locator('.workspace-trust-editor .monaco-button', { hasText: /^Trust$/ }).first().click({ timeout: 30_000 });
			await win.waitForTimeout(15_000);
			await win.screenshot({ path: path.join(out, `${name}-1-trusted.png`) });
			report.start = { views: await shownViews(win), webviews: await webviews(win) };
		}
		await win.locator('.monaco-workbench').click({ position: { x: 720, y: 450 } }).catch(() => {});
		await win.keyboard.press('Control+Alt+Shift+KeyA');
		await win.waitForTimeout(8_000);
		await win.screenshot({ path: path.join(out, `${name}-2-agents.png`) });
		report.agents = { views: await shownViews(win), webviews: await webviews(win) };
		report.restrictedMode = await win.evaluate(() => /Restricted Mode/.test(document.querySelector('.part.statusbar')?.textContent ?? '') || /Restricted Mode/.test(document.title));
		for (const [when, seen] of [['as it opens', report.start], ['with the Agents view shown', report.agents]]) {
			const shown = seen.webviews.filter((w) => w.text.length > 0);
			if (!shown.length) report.problems.push(`${when}: the Agents panel is empty (no FriedLiver webview shows any text)`);
			else if (name === 'restricted' && !shown.some((w) => w.text.includes(RESTRICTED_TITLE))) report.problems.push(`${when}: no "${RESTRICTED_TITLE}"`);
		}
		if ((name === 'restricted') !== report.restrictedMode) report.problems.push(`Restricted Mode is ${report.restrictedMode ? 'on' : 'off'}`);
	} catch (e) {
		report.problems.push(`failed: ${e.message.split('\n')[0]}`);
	} finally {
		await app.close().catch(() => {});
		fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
	}
	console.log(JSON.stringify(report, null, 2));
	return report;
}

const reports = [];
for (const [name, opts] of [['restricted', { folder: true }], ['no-folder', { folder: false }], ['trusted', { folder: true, trust: true }]]) {
	reports.push(await run(name, opts));
}
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(reports, null, 2));
const failed = reports.filter((r) => r.problems.length);
for (const r of failed) console.error(`${r.case}: ${r.problems.join('; ')}`);
process.exit(failed.length ? 1 : 0);
