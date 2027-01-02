import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const core = path.resolve(here, '../../agent-core');
const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

// The agent core lives in agent-core/ at the repo root. Packages it shares with
// this extension resolve from the extension's own node_modules, so the bundle
// holds one copy and builds without the app's dependencies installed.
const ownPackages = {
  name: 'own-packages',
  setup(build) {
    build.onResolve({ filter: /^(@agentclientprotocol\/sdk|react|react-dom|@base-ui\/react)(\/|$)/ }, (args) => {
      if (args.pluginData?.own) return undefined;
      return build.resolve(args.path, { kind: args.kind, resolveDir: here, pluginData: { own: true } });
    });
  },
};

const shared = {
  bundle: true,
  minify: production,
  // Not keepNames: it wraps functions in a helper of the bundle's own, and browser.ts sends extractPage's text into web
  // pages, where that helper does not exist (every browser_snapshot failed with "c is not defined" in released builds).
  sourcemap: !production,
  logLevel: 'warning',
  absWorkingDir: here,
  plugins: [ownPackages],
  alias: { '@friedliver/main': path.join(core, 'main') },
};
const node = { ...shared, platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'] };
const web = { ...shared, platform: 'browser', format: 'iife', target: 'chrome120', jsx: 'automatic', define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') } };

const builds = [
  { ...node, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js' },
  // The offline demo agent, started with the editor's own runtime.
  { ...node, entryPoints: [path.join(core, 'demo/fakeAgent.mjs')], outfile: 'dist/demo-agent.js' },
  // Antigravity: FriedLiver's ACP adapter for `agy`, which has no ACP mode; also started with the editor's runtime.
  { ...node, entryPoints: [path.join(core, 'main/agents/agyAcpMain.ts')], outfile: 'dist/agy-acp.js' },
  // A model behind any OpenAI-compatible endpoint (a provider, Ollama, LM Studio) as an agent: custom agents whose
  // command is `friedliver:openai` start it with the editor's runtime.
  { ...node, entryPoints: [path.join(core, 'main/agents/openaiAcpMain.ts')], outfile: 'dist/openai-agent.js' },
  // The FriedLiver tools: an MCP server each agent session starts, which talks to the editor over a local socket.
  { ...node, entryPoints: ['src/bridge/server.ts'], outfile: 'dist/bridge.js' },
  // The browser tools for Claude Code outside FriedLiver: the stdio server its ~/.claude.json entry starts.
  { ...node, entryPoints: ['src/bridge/externalStdio.ts'], outfile: 'dist/externalStdio.js' },
  // Maya's engine for her own app, put with it and not in the editor.
  { ...node, entryPoints: ['src/standalone/main.ts'], outfile: path.resolve(here, '../../maya-app/engine/maya.js') },
  // Scales the Images view's thumbnails off the extension host's thread.
  { ...node, entryPoints: ['src/host/thumbWorker.ts'], outfile: 'dist/thumbWorker.js' },
  { ...web, entryPoints: { chat: 'src/webview/chat.tsx', tasks: 'src/webview/tasks.tsx', accounts: 'src/webview/accounts.tsx', setup: 'src/webview/setup.tsx', welcome: 'src/webview/welcome.tsx', command: 'src/webview/command.tsx', restricted: 'src/webview/restricted.tsx', remote: 'src/remote/phone/app.tsx' }, outdir: 'media/dist' },
  // Integration tests that run inside the editor (see src/test).
  { ...node, entryPoints: { run: 'src/test/run.ts', suite: 'src/test/suite.ts' }, outdir: 'dist/test', external: ['vscode'] },
];

if (watch) {
  const contexts = await Promise.all(builds.map((b) => esbuild.context(b)));
  await Promise.all(contexts.map((c) => c.watch()));
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
}
