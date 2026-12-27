// Identical anchored grammar in the native Companion. Never interpret arbitrary command arguments.
const rules = require('./test-tasks.json');
const pattern = body => new RegExp(rules.prefix + '(?:' + body + ')' + rules.suffix, 'i');
const run = pattern(rules.run);
const repair = pattern(rules.run + rules.repair + '|' + rules.fixOnly);

function testTask(text) {
  if (text.length > 300 || /[\r\n]/.test(text)) return null;
  const request = text.trim().replace(/’/g, "'").replace(/ +/g, ' ');
  const fix = repair.test(request);
  if (!fix && !run.test(request)) return null;
  return [request, rules.instructions, fix ? rules.fix : rules.readOnly].join(' ');
}

const stop = new RegExp(rules.stop, 'i');
function stopTests(text) { return stop.test(text.trim()); }

const projects = Object.entries(rules.projects).map(([action, body]) => [action, pattern(body)]);
function projectTask(text) {
  if (text.length > 300 || /[\r\n]/.test(text)) return null;
  const request = text.trim().replace(/’/g, "'").replace(/ +/g, ' ');
  for (const [action, regex] of projects) {
    const match = regex.exec(request);
    if (match) return { action, target: match[1] || '' };
  }
  return null;
}

module.exports = { testTask, stopTests, projectTask };
