// macOS's Local Network question about the RUNNER's own agent ("Allow “hosted-compute-…” to find devices on local
// networks?"), answered Allow as the runner's owner would, and no other prompt: FriedLiver's own questions stay for the
// suites to see. Prints what it answered (nothing when there was nothing to answer). JXA, from runnerPrompt.sh.
// release-check.yml run 50678565502: that alert came up as the second suite started and stayed on top for the rest of
// the job, so FriedLiver refused every click under it (a system prompt is the person's to answer).
function run() {
  const se = Application('System Events');
  const answered = [];
  const safe = (f, or) => {
    try {
      return f();
    } catch {
      return or;
    }
  };
  for (const p of se.processes.whose({ name: 'UserNotificationCenter' })()) {
    for (const w of safe(() => p.windows(), [])) {
      const all = safe(() => w.entireContents(), []);
      const text = all
        .filter((e) => safe(() => e.class(), '') === 'staticText')
        .map((e) => String(safe(() => e.value(), '') || safe(() => e.name(), '') || ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!/local networks?/i.test(text) || !/hosted-compute/i.test(text)) continue;
      const allow = all.find((e) => safe(() => e.class(), '') === 'button' && safe(() => e.name(), '') === 'Allow');
      if (!allow) continue;
      // An accessibility press, no pointer or key event: nothing the take-over watcher could take for the person's hand.
      const pressed = safe(() => {
        allow.actions.byName('AXPress').perform();
        return true;
      }, false);
      if (pressed) answered.push(text);
    }
  }
  return answered.join('\n');
}
