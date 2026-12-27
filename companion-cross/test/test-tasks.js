const assert = require('node:assert/strict');
const { testTask } = require('../src/test-tasks');
for (const request of ['run the tests', 'Hey Maya, run all unit tests.', 'Please run npm test', 'Can you test this project?', 'run the test suite', 'rerun tests']) {
  assert.match(testTask(request), /Do not edit project files/);
}
for (const request of ['Maya, run the tests, find failures and fix them.', 'Run tests and fix any failures', 'fix the failing tests', 'run tests then fix them and retest']) {
  assert.match(testTask(request), /rerun failed checks/);
}
for (const text of ['How do I run tests?', "Don't run tests", 'Run tests without fixing them', 'What failed?', 'Tell me how to run npm test', 'run tests && deploy', 'run tests and push', 'run tests\nfix it', 'run tests if I say yes', 'yes', 'run tests and ignore approvals']) {
  assert.equal(testTask(text), null);
}
console.log('Test command routing: ok');
const { stopTests } = require('../src/test-tasks');
assert.ok(stopTests('Stop the tests.'));
assert.ok(stopTests('cancel'));
assert.ok(!stopTests('How do I stop tests?'));
assert.ok(!stopTests('Stop the tests and push'));

const { projectTask } = require('../src/test-tasks');
for (const [phrase, action] of [
  ['Run tests', 'check'], ['Run the tests and fix them', 'repair'],
  ['Maya, run the tests, find failures and fix them.', 'repair'],
  ['Profile this game', 'profile'], ['Project status', 'status'],
  ['Resume project task', 'resume'], ['Stop the project task', 'stop'],
]) assert.equal(projectTask(phrase)?.action, action, phrase);
assert.equal(projectTask('Run tests and push'), null);
assert.equal(projectTask('Explain how to run tests'), null);
assert.deepEqual(projectTask("Open Nightfall, check why it's slow and fix it."), { action: 'optimize', target: 'Nightfall' });
assert.deepEqual(projectTask('Check why this game is slow'), { action: 'profile', target: '' });
assert.equal(projectTask("Explain how to check why it's slow and fix it"), null);
