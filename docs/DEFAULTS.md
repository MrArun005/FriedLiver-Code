# FriedLiver fork: themes and defaults

Upstream reference: VS Code `1.142.0` (tag `d956e8a6`). Line numbers below are
from that tag.

## What ships

`extensions/friedliver-theme` is a built-in extension with no code. It
contributes six color themes, the FriedLiver Icons product icon theme (stroke
icons), the FriedLiver Files file icon theme and a set of `configurationDefaults`.

| Theme | uiTheme | File |
|---|---|---|
| FriedLiver Dark (default, Beacon) | vs-dark | `themes/friedliver-dark-color-theme.json` |
| FriedLiver Light (default light, Beacon) | vs | `themes/friedliver-light-color-theme.json` |
| FriedLiver Black Blue | vs-dark | `themes/friedliver-black-blue-color-theme.json` |
| FriedLiver Light Blue | vs | `themes/friedliver-light-blue-color-theme.json` |
| FriedLiver Midnight Blue | vs-dark | `themes/friedliver-midnight-blue-color-theme.json` |
| FriedLiver Graphite | vs-dark | `themes/friedliver-graphite-color-theme.json` |

The theme JSONs are generated. Edit `palette.json`, then run
`node extensions/friedliver-theme/scripts/generate-themes.mjs`.
`test/themes.test.ts` fails if the JSONs drift from the palette, if any
text pair drops below WCAG AA (4.5:1), if an icon, squiggle or keyboard focus
ring drops below 3:1, if any token color drops below 4.5:1 on the editor
background, if a border between two differently toned regions stops being
transparent, or if neighbouring surfaces stop differing in tone (1.04:1).
`.vscodeignore` keeps `scripts/` and `palette.json` out of the packaged
extension.

Each theme sets about 800 workbench colors. Every key exists in the 1.142
color registry. The keys were checked against every `registerColor(...)` in
`src/vs` and every `contributes.colors` in `extensions/`.

### How the palette maps

| Token | Used for |
|---|---|
| `sunken` | inputs, dropdowns, checkboxes, command center, peek editor, notebook cell editors |
| `ground` | editor, terminal, active tab (classic and Modern UI connected tabs), breadcrumbs, output |
| `panel` | chrome: side bars, activity bar, panel, status bar, title bar, tab strip, and Modern UI's shell and cards (`modernUI.shellBackground`, `surface.background`); also menus, widgets, notifications, quick input |
| `raised` | selected and focused rows, the selected activity item and pane tab (`modernActivityBarItem.*`, `modernTab.*`), secondary buttons, quiet badges, status bar remote/debug/error/warning items. Hover is `raised` at 60% |
| `line` / `line-strong` | seams inside one tone only: split editors, stacked views, menu separators, overlay outlines. Borders between surfaces of different tones are transparent: side bar, activity bar, panel, tab strip, title bar, status bar, sticky scroll headers, and Modern UI's card frames (`surface.border`, `modernPanel.border`, `modernActivityBar.border`, `editor.border`) |
| `accent` | only: primary button, prominent extension button, activity badge, chat "needs input" indicator |
| `accent-line` | focus rings (`focusBorder`, list focus outline, input focus). Set per theme in `palette.json`; the theme test keeps a ring at least 3:1 against every surface |
| `info` | an agent working: progress bar, chat in-progress border, queued tests, running notebook cells |
| `warn` | git modified (decorations, gutter, overview ruler, minimap) and terminal yellow. Exception: warning diagnostics also use it, because VS Code needs a hue for warnings that is distinct from errors, and the palette has no other |
| `ok` / `bad` | git added and deleted, diff inserted and removed, test pass and fail, errors |

FriedLiver Dark and FriedLiver Light also pin about 80 keys each in
`palette.json` (`overrides`): the floating surfaces, links in the decision
blue, and the agent hues. The older four themes use the mapping above as is.

Other decisions:
- The cursor is `text`, not `accent`. Selection, word highlight and bracket
  match use `text-2` at low alpha, so nothing blue appears unless something
  needs a decision. Find matches use the syntax `type` hue.
- Tone, not lines. Upstream's Modern UI (`workbench.experimental.modernUI`,
  on by default in 1.142) draws the side bars and panel as floating cards;
  FriedLiver turns it off, so the editor and Agents panel stay attached
  with one line of one strength between any two parts, straight across the
  window (the owner, 2026-12-30: better partitions, lines and borders). The shell
  and the parts are all `panel`, with transparent frames, so the
  chrome reads as one quiet surface and the editor is a `ground` well inside
  it. The resting sash grips are hidden (`modernSash.gripForeground` is
  transparent): a splitter shows only on hover, as a `muted` bar
  (`sash.hoverBorder`).
- Active tab: `ground`, connected to the editor by tone alone (no top
  border, `tab.activeBorderTop` is transparent). Inactive tabs: `muted` on
  `panel`, with a `raised` hover. The panel's active title keeps a subtle
  `text` underline in the classic layout.
- Activity bar: the selected item is `raised` with `text`.
  `activityBar.activeBorder` is `text-2`; the workbench stylesheet (patch
  0110) draws it as a short pill at the bar's edge instead of the full-height
  stripe.
- Status bar: `panel` with `muted` text and no top border. Debugging, remote,
  offline, error and warning items are `raised` chips with readable text.
  There is no colored bar.
- Scrollbar sliders are `muted` at 25/45/60% (rest, hover, drag); the
  stylesheet paints them thin and rounded.
- Comments are upright, with no italic anywhere except `markup.italic`.
- Functions use `identifier`, because the syntax palette has no function hue.
  The upstream Electron app's Monaco theme did the same.
- Bracket pairs cycle keyword, type, number. Indent guides use `line`; the
  active guide uses `line-strong`.
- The terminal ANSI colors come from the palette. Bright variants are mixed
  25% toward white in dark themes and 15% toward black in the light theme,
  so all 16 colors stay above 4.5:1. The only exception is ANSI black in dark
  themes, which is the raised surface on purpose.

## configurationDefaults the extension sets

An extension's `configurationDefaults` can only override settings with
`window`, `resource`, `language-overridable` or `machine-overridable` scope.
Settings with `disallowConfigurationDefault` are rejected too. The rule is in
`src/vs/workbench/api/common/configurationExtensionPoint.ts:217-231`, which
warns "Only defaults for machine-overridable, window, resource and language
overridable scoped settings are supported." Object-valued defaults merge with
the registered default rather than replacing it
(`src/vs/platform/configuration/common/configurationRegistry.ts:714-736`).
Every key below was checked against its registration. User and workspace
settings override all of them.

| Setting | Value | Scope (source) | Why |
|---|---|---|---|
| `workbench.colorTheme` | `FriedLiver Dark` | window (`services/themes/common/themeConfiguration.ts:35`) | design |
| `workbench.preferredDarkColorTheme` | `FriedLiver Dark` | window (`:45`) | design |
| `workbench.preferredLightColorTheme` | `FriedLiver Light` | window (`:55`) | design |
| `workbench.productIconTheme` | `friedliver-icons` | window | stroke icons (Beacon) |
| `workbench.iconTheme` | `friedliver-files` | window | file icons to match |
| `editor.fontFamily` | `'Geist Mono', 'JetBrains Mono', 'Cascadia Code', Menlo, Consolas, monospace` | language-overridable (`editor/common/config/editorOptions.ts:6416`) | fonts |
| `editor.fontSize` | `13` | language-overridable | fonts |
| `editor.lineHeight` | `24` (px) | language-overridable | the approved Editor board: 13px code on 24px lines |
| `editor.fontLigatures` | `false` | language-overridable | fonts |
| `terminal.integrated.fontFamily` | same as the editor | window (`contrib/terminal/common/terminalConfiguration.ts:179`) | fonts |
| `terminal.integrated.fontSize` | `13` | window (`:222`) | fonts |
| `terminal.integrated.lineHeight` | `1.45` | window (`:234`) | 24px lines on the board; full-screen programs keep their boxes closed |
| `terminal.integrated.fontLigatures.enabled` | `false` | window (`:195`) | fonts |
| `terminal.integrated.initialHint` | `false` | window | a new terminal is empty, as on the board |
| `editor.minimap.enabled` | `false` | window (`editorOptions.ts:3505`) | quieter, and one canvas fewer per editor |
| `editor.hideCursorInOverviewRuler`, `editor.scrollBeyondLastLine` | `true`, `false` | language-overridable | no marks beside the code, and no scrollbar on a file that fits |
| `workbench.editor.decorations.colors`, `.badges` | `false` | window | a tab is its file's name |
| `scm.diffDecorations` | `none` | window | the agent's lines are marked with Keep and Undo; Source Control has the rest |
| `terminal.integrated.shellIntegration.decorationsEnabled` | `never` | window | no dots beside the commands |
| `editor.overviewRulerBorder` | `false` | language-overridable (`editorOptions.ts:6584`) | quieter |
| `editor.guides.bracketPairs`, `editor.guides.indentation`, `editor.bracketPairColorization.enabled` | `false` | language-overridable | the code alone, as on the Editor board: no lines through it, brackets in the text's colour |
| `editor.renderFinalNewline` | `off` | language-overridable | no number for the empty line after the last one |
| `editor.unicodeHighlight.includeStrings` | `false` | language-overridable | no box around a minus sign in a text; look-alike letters in the code itself are still marked |
| `editor.renderLineHighlight` | `line` | language-overridable | pinned |
| `editor.cursorBlinking` | `smooth` | language-overridable (`editorOptions.ts:6251`) | the caret fades instead of flashing, **and it is the cheap one at idle** (measured, see below) |
| `editor.cursorSmoothCaretAnimation` | `on` | language-overridable (`editorOptions.ts:6258`) | the caret glides to its new position; a CSS transition, no extra rendering |
| `editor.smoothScrolling` | `true` | language-overridable (`editorOptions.ts:6780`) | animated scrolling; only runs while scrolling |
| `editor.stickyScroll.enabled` | `true` | language-overridable (`editorOptions.ts:3204`) | keeps the enclosing scopes in view; already the upstream default, pinned |
| `editor.padding.top` | `8` | language-overridable (`editorOptions.ts:3665`) | the first line doesn't touch the tabs |
| `window.commandCenter` | `false` | window (`browser/workbench.contribution.ts:917`) | there is no title bar (patch 0260); search is the first icon and the list's Search |
| `window.menuBarVisibility` | `compact` | application | with no title bar the menu is the first button of the activity bar, under the side bar’s own (Windows and Linux) |
| `breadcrumbs.enabled` | `false` | window | the approved Editor board: a tab row, then the code |
| `workbench.tree.indent` | `16` | window (`platform/list/browser/listService.ts:1417`) | nesting is easier to follow than with 8px |
| `workbench.list.smoothScrolling` | `true` | window (`listService.ts:1430`) | lists and trees scroll like the editor |
| `terminal.integrated.smoothScrolling` | `true` | window (`contrib/terminal/common/terminalConfiguration.ts:660`) | the terminal scrolls like the editor; wheel scrolling only |
| `workbench.fontAliasing` | `antialiased` | window (`browser/workbench.contribution.ts:727`) | macOS only; thinner text on dark surfaces |
| `workbench.layoutControl.enabled` | `false` | window (`workbench.contribution.ts:803`) | quieter title bar |
| `workbench.tips.enabled` | `false` | window (`workbench.contribution.ts:823`) | quieter empty editor |
| `extensions.ignoreRecommendations` | `true` | window (`contrib/extensions/browser/extensions.contribution.ts:197`) | no recommendation toasts |
| `typescript.disableAutomaticTypeAcquisition` | `true` | window (`extensions/typescript-language-features/package.json`) | memory, see memory-plan.md item 5 |
| `files.watcherExclude` | adds `**/node_modules/*/**` and the tool caches `**/{.venv,venv,__pycache__,.mypy_cache,.pytest_cache,.next,.nuxt,.turbo,.parcel-cache,.gradle}/**` (each its own key) (merged with the upstream defaults) | resource (`contrib/files/browser/files.contribution.ts:294`) | memory, see memory-plan.md item 4; the caches: watcher and extension-host CPU during `pip install`, `next build` and the like (CORE-PERF C10). Build outputs (`dist`, `build`, `target`, `out`) and `node_modules` as a whole stay watched on purpose: extensions' recursive `createFileSystemWatcher` calls inherit `files.watcherExclude` (`api/common/extHostFileSystemEventService.ts:178-190`), and TypeScript watches through them (`tsServer/fileWatchingManager.ts:57`), so `tsc -b` project references, cargo and gradle outputs, and newly installed packages would go stale |
| `typescript.tsserver.useSyntaxServer` | `never` | window (`extensions/typescript-language-features/package.json:2523`) | one tsserver per window instead of two, est. −40–80 MB and one Node process with TS/JS open (CORE-PERF C5). **Trade-off:** on large projects, syntax features (outline, folding, breadcrumbs, document highlights) wait for the semantic server's project load instead of answering at once. The key must be the `typescript.*` one: the extension reads `js/ts.tsserver.useSyntaxServer` first but only when a user or workspace set it (`src/utils/configuration.ts:23-37` ignores defaults there), then falls back to `typescript.*`, which sees this default. Either key in user settings wins |
| `workbench.startupEditor` | `none` | resource (`contrib/welcomeGettingStarted/browser/gettingStarted.contribution.ts:317`) | no Welcome editor in a window with nothing to restore: est. −5–15 MB renderer and the time to restore it (CORE-PERF C8). Walkthroughs stay under Help |
| `extensions.experimental.deferredStartupFinishedActivation` | `true` | window (`contrib/extensions/browser/extensions.contribution.ts:312`) | `onStartupFinished` extensions activate in 50 ms slices (`api/common/extHostExtensionService.ts:622-645`) instead of all in one extension-host task: fewer long tasks and less input lag in the first seconds. Each such extension may activate a few hundred ms later (CORE-PERF C7) |
| `workbench.tree.renderIndentGuides` | `none` | window | names only, as on the Editor board; 16px steps show the nesting |
| `workbench.list.density` | `comfortable` | window | design |
| `workbench.secondarySideBar.defaultVisibility` | `visibleInWorkspace` | window | the Agents panel opens with a project |
| `workbench.hover.delay` | `500` | window | fewer accidental hovers |
| `workbench.editor.tabSizing` | `shrink` | window | more tabs fit; every chat is its own editor tab |
| `workbench.experimental.modernUIEditorTabStyle` | `pill` | window | Beacon pill tabs, no line above the active tab |
| `workbench.experimental.modernUI` | `false` | window | attached parts with one line between any two, not floating cards; glass stays on. Also the built-in default (patch 0110): the layout reads it before an extension's default, and showed half of each |
| `workbench.editor.useModal` | `off` | window | settings and other editors open as tabs, not a modal |
| `workbench.settings.editor` / `workbench.settings.useSplitJSON` | `ui` / `false` | window | the settings UI, not split JSON |
| `editor.inlineSuggest.showToolbar` | `never` | language-overridable | quieter |
| `scm.diffDecorationsGutterPattern` | added solid, modified striped (`added: false, modified: true`) | resource | design |
| `diffEditor.renderSideBySideInlineBreakpoint` | `900` | window | side by side down to 900px wide |
| `diffEditor.experimental.showMoves` | `true` | window | moved code shows as a move, not a delete plus an add |

The icon-theme rows and the rows from `workbench.tree.renderIndentGuides` down
were added after the 1.142 check; their Scope column is not re-checked against
the source.

Why `editor.cursorBlinking` stays `smooth` and not upstream's `blink`
(CORE-PERF C6 tried `blink` and measured it worse). `blink` toggles the caret
from a 500 ms JS interval **for as long as an editor has focus**, a renderer DOM
update plus a GPU composite each time
(`editor/browser/viewParts/viewCursors/viewCursors.ts`, `_updateBlinking`).
`smooth` is a CSS animation of 20 × 0.5 s (`viewCursors.css`) that stops 10 s
after the last caret change and leaves the caret visible. Both stop when the
editor loses focus. On editor-bench (macOS CI, a `.ts` file focused, idle),
the release with `blink` idled at 5.97 % of a core against 2.56 % with
`smooth` (+3.41 points: renderer +2.29, GPU +1.29); the perf build went from
7.10 % to 2.38 % when `smooth` was put back. Beyond noise in five runs
(2026-10-17 runs 2–5 and 7; `FriedLiver-Code-design/PERF-RESULTS.md`).

The editor and list defaults above cost no memory: smooth scrolling and the
caret glide only run while something moves, and sticky scroll and the
command center were already on upstream. The memory-related defaults
(minimap off, no automatic type acquisition, `node_modules` out of the file
watcher) are unchanged. A comfortable row height is not among them: list and
tree rows are virtualized at fixed heights in code (22px), so the stylesheet
rounds and insets rows instead of resizing them.

The custom title bar is already upstream's default:
`window.titleBarStyle` defaults to `custom` in 1.142
(`src/vs/workbench/electron-browser/desktop.contribution.ts:243-248`). It is
application-scoped, so the extension couldn't set it anyway.

## Process and engine defaults (patches and the Agents extension)

Not settings, but defaults that change what runs. Measured in
[benchmarks.md, "Cutting memory at the app level"](benchmarks.md#cutting-memory-at-the-app-level).

| Default | Value | Where | Why, and how to undo |
|---|---|---|---|
| Debug task labels for launch.json's schema | collected when the first JSON or JSONC model opens, not 5 s after the window opens | patch 0050, `debugAdapterManager.ts` | memory: collecting them made npm's task provider open `package.json`, which started the JSON language server, `configuration-editing` and `extension-editing` in every JavaScript folder. `preLaunchTask` completions in launch.json work as before |
| Extension host's shell environment (`friedliver.fastShellEnv`, application scope) | `true`: on a launch from the Dock/desktop the extension host starts with the environment of the last launch instead of waiting for `$SHELL -i -l -c` (often 0.3–2 s with nvm, pyenv or conda; upstream waits, `localProcessExtensionHost.ts:221-226`). The real one is still resolved in the background; when it arrives, every changed variable is sent to the running extension host (applied to its `process.env`, so processes extensions spawn from then on get it) and the allow-listed part is saved for next time | patch 0200 | the extension host, git, language servers and agents start that much sooner. Terminals and tasks always wait for the real environment. The first launch (no cache yet) and launches from the CLI (the environment is already there) behave as upstream. An extension that copied `process.env` before the update keeps the old values for that session; `Developer: Restart Extension Host` picks up the new ones. Set `false` to always wait, as upstream |
| Node.js compile cache on macOS and Linux (argv.json `"node-compile-cache"`) | on: the extension host, shared process and pty host keep a writable cache in `CachedData/<commit>/node/<kind>` in the user data folder; upstream has it on Windows only, as a read-only cache generated at build time (`base/node/nodeCompileCache.ts:64-72`) | patch 0210 | from the second launch on, those processes (and the extensions the extension host loads at startup: `git`, `friedliver-agents`, `github`, `npm`) skip compiling their JavaScript. The main process is not covered: its single bundle is compiled before the user data folder is known. Undo: `"node-compile-cache": false` in argv.json (Preferences: Configure Runtime Arguments) or `NODE_DISABLE_COMPILE_CACHE=1`, then restart |
| How agents reach the FriedLiver tools | over MCP's streamable HTTP, at `http://127.0.0.1:<port>/mcp` in the extension host, for agents that advertise `mcpCapabilities.http`; otherwise a `dist/bridge.js` process per session | Agents extension (`src/bridge/http.ts`) | memory: no 19 MB process per chat. No setting of its own; `friedliver.connections.agentToAgent: off` still gives sessions no tools at all. Security: SECURITY.md, "The HTTP endpoint" |

## Settings an extension can't override (for the build owner)

These have `application` or `machine` scope, so the extension point drops
them with a warning.

**Desktop `product.json` has no `configurationDefaults` key.** In 1.142 the
only product-level defaults hook is the web embedder's
`IWorkbenchConstructionOptions.configurationDefaults`
(`src/vs/workbench/browser/web.api.ts:315`, consumed in
`src/vs/workbench/services/configuration/browser/configuration.ts:48-49`).
The build owner has two options. One is to switch the feature off through
`product.json` keys, shown in the right-hand column (this is how VSCodium
does it). The other is a small patch that reads a new `configurationDefaults`
field from `IProductService` and passes it to
`configurationRegistry.registerDefaultConfigurations()` next to that line.

| Setting | Suggested | Scope (source) | product.json route |
|---|---|---|---|
| `telemetry.telemetryLevel` | `off` | application (`src/vs/platform/telemetry/common/telemetryService.ts:321-339`) | ship no `aiConfig`/`ariaKey` keys. Code-OSS has none, so telemetry is a no-op |
| `workbench.enableExperiments` | `false` | application (`src/vs/workbench/services/assignment/common/assignmentService.ts:618`) | omit `tasConfig` |
| `update.mode` | `manual` (or `none` until FriedLiver has an update feed) | application (`src/vs/platform/update/common/update.config.contribution.ts:19`) | omit `updateUrl` and the update service stays idle. `none` also stops the Agents extension's release check |
| `update.showReleaseNotes` | `false` | application (`update.config.contribution.ts:74`) | omit `releaseNotesUrl` |
| `extensions.autoCheckUpdates` | `false` | application (`contrib/extensions/browser/extensions.contribution.ts:190`) | follows `extensionsGallery`; with no gallery, nothing is checked |
| `extensions.autoUpdate` | `false` | application (`extensions.contribution.ts:139`) | same |
| `workbench.welcomePage.walkthroughs.openOnInstall` | `false` | machine (`contrib/welcomeGettingStarted/browser/gettingStarted.contribution.ts:311`) | patch default |
| `window.titleBarStyle` | `custom` | application (`desktop.contribution.ts:243`) | already the upstream default |
| `window.menuStyle` | `inherit` (custom menus on macOS too) | application (`desktop.contribution.ts:270`) | patch 0110 |
| `window.dialogStyle` | `custom` | application (`desktop.contribution.ts:291`) | patch 0110 |
| `workbench.modernUIFrostedGlassOpacity` | `84` (the spec's glass alpha) | application (`workbench.contribution.ts:853`) | patch 0110 |
| `gulp.autoDetect`, `grunt.autoDetect`, `jake.autoDetect` | `off` | application (`extensions/{gulp,grunt,jake}/package.json`) | already `off` upstream |

## Security-relevant defaults

What the fork keeps or changes from upstream, for the threat model in
[SECURITY.md](../SECURITY.md).

| Default | Value | Where |
|---|---|---|
| Workspace trust (`security.workspace.trust.enabled`) | on, as upstream | not changed. The Agents extension declares `untrustedWorkspaces.supported: "limited"`: in Restricted Mode it only shows "Trust this folder to use agents" with VS Code's own trust dialog, and starts in full once trusted |
| Renderer sandbox, context isolation | as upstream | no patch touches them. `scripts/dev.mjs` adds `--no-sandbox` only for dev runs as root on Linux |
| Telemetry | off | `enableTelemetry: false`, no telemetry keys in product.json |
| Update service | none | no `updateUrl` |
| FriedLiver release check (`friedliver.update.mode`) | `notify`: 30 s after start, then every 4 h; application scope | Agents extension, FriedLiver app only. One anonymous GET to `api.github.com/repos/MrArun005/FriedLiver-Code/releases?per_page=30` (the newest release with this platform's files); also off when `update.mode` is `none` |
| Cached shell environment (`friedliver.fastShellEnv`) | only an allow-list is stored (`PATH`, `MANPATH`, `INFOPATH`, `LANG`, `LANGUAGE`, `LC_*`, `NVM_*`, `PYENV_*`, `RBENV_*`, `CONDA_*`, `ASDF_*`, `HOMEBREW_*`, `XDG_*`, `VIRTUAL_ENV`, `JAVA_HOME`, `GOPATH`, `GOROOT`, `GOBIN`, `CARGO_HOME`, `RUSTUP_HOME`, `VOLTA_HOME`, `BUN_INSTALL`, `PNPM_HOME`, `DENO_INSTALL`, `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `SDKMAN_DIR`, `NODE_PATH`), and any name containing `TOKEN`, `KEY`, `SECRET`, `PASSWORD`, `PASSWD`, `CREDENTIAL`, `AUTH`, `COOKIE`, `SESSION`, `PRIVATE`, `CERT` or ending in `PASS` is refused even under an allowed prefix (`NVM_AUTH_HEADER`, `HOMEBREW_GITHUB_API_TOKEN`). Stored in the application storage database in the user data folder (`friedliver.shellEnvCache`). Secrets the shell exports reach the running extension host only in memory, as upstream | patch 0200, `test/shellEnvCache.test.ts` |
| Extension signature checks (`extensions.verifySignature`) | on, application scope | patch 0040: Open VSX signatures, checked with a pinned Ed25519 key; a mismatch is refused, no signature asks first ([EXTENSION-SIGNATURES.md](EXTENSION-SIGNATURES.md)) |
| Unsigned extensions you allowed (`extensions.allowUnsigned`) | `[]`, application scope | patch 0040; Install Anyway adds the extension's id, remove it to be asked again; never covers a signature that doesn't match |
| Agent program (`friedliver.agents.*.command`, `.args`) | machine scope | Agents extension; read from user settings only |
| Link protection (`linkProtectionTrustedDomains`) | `https://open-vsx.org` | product.json; other links ask before they open |
| FriedLiver tools endpoint for agents that take MCP over HTTP | 127.0.0.1 only, random port, open from the first such session until the window closes; each request needs its chat's token (`Authorization: Bearer`), and another Host or Origin is refused | Agents extension, `src/bridge/http.ts`; SECURITY.md, "The HTTP endpoint" |

## Geist fonts

Patch `0100-bundle-geist-fonts` ships Geist and Geist Mono (OFL-1.1, variable
woff2, Latin and Latin-ext) in `src/vs/workbench/browser/media/fonts/`. It adds
the `@font-face` rules and puts Geist first in the workbench font stacks in
`style.css`, makes Geist Mono the first editor font on every platform
(`fontInfo.ts`), teaches the build's esbuild loader `.woff2`
(`build/next/index.ts`), and re-measures editor fonts once the web fonts finish
loading (`displayChangeRemeasureFonts.ts`). The system fonts stay as fallbacks.
