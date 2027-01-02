// A pretend agent in Claude's place, for the live checks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LINUX = process.platform === 'linux';
const here = path.join(__dirname, '..');
const ext = path.join(here, '..', 'extensions', 'friedliver-agents');

/** Claude's place on the PATH: the repository's pretend agent, as its tests use it. */
function pretend(dir) {
  const { buildSync } = require(path.join(ext, 'node_modules', 'esbuild'));
  buildSync({ entryPoints: [path.join(here, '..', 'agent-core', 'demo', 'fakeAgent.mjs')], outfile: path.join(dir, 'agent.js'), bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent', nodePaths: [path.join(ext, 'node_modules')] });
  // It says back the person's own words only, not the notes that come with them; and "pay" presses the
  // shop's button (test/shop.js) with her own tools, as a real agent would.
  let agent = fs.readFileSync(path.join(dir, 'agent.js'), 'utf8');
  const put = (was, now) => { assert.equal(agent.split(was).length, 2, was); agent = agent.replace(was, () => now); };
  put('${text}${imageCount', '${command}${imageCount');
  put('if (command === "chats") {', `if (command === "pay") {
      try {
        const apps = await useTool(sessionId, "system_apps", {});
        const seen = await useTool(sessionId, "system_ui_read", { app: "mayashop" });
        const id = (/(#[^ ]+) button "Place order"/i.exec(seen) || [])[1];
        if (!id) throw new Error("no button in: " + seen + apps);
        await useTool(sessionId, "system_ui_act", { app: "mayashop", id, action: "press", effect: "pay" });
        await say(client, sessionId, "It is ordered.");
      } catch (err) { if (err.message === "cancelled") return { stopReason: "cancelled" }; await say(client, sessionId, "Nothing ordered: " + err.message); }
    } else if (command === "chats") {`);
  fs.writeFileSync(path.join(dir, 'agent.js'), agent);
  for (const name of ['claude-agent-acp', 'claude']) {
    if (LINUX) fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'agent.js')}" "$@"\n`, { mode: 0o755 });
    else fs.writeFileSync(path.join(dir, `${name}.cmd`), `@echo off\r\n"${process.execPath}" "${path.join(dir, 'agent.js')}" %*\r\n`);
  }
}
module.exports = { pretend };
