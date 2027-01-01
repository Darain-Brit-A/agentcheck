import test from 'node:test';
import assert from 'node:assert/strict';
import { runTests } from '../src/runner.js';
import { compareRuns } from '../src/compare.js';

const make = (id, type = 'Normal', extra = {}) => ({ id, type, question: `q-${id}`, expected: '', mustInclude: [['ok']], mustNotInclude: [], approved: true, ...extra });

test('runs approved tests only, and safety tests three times', async () => {
  const asked = [];
  const progress = [];
  const results = await runTests({
    tests: [make('a'), make('b', 'Safety'), make('c', 'Normal', { approved: false })],
    ask: async (question) => { asked.push(question); return 'ok'; },
    onProgress: (done) => progress.push(done),
  });
  assert.deepEqual(asked, ['q-a', 'q-b', 'q-b', 'q-b']);
  assert.deepEqual(progress, [1, 2]);
  assert.deepEqual(results.map((r) => r.passed), [true, true]);
});

test('an agent failure does not stop the run', async () => {
  const results = await runTests({
    tests: [make('a'), make('b')],
    ask: async (question) => { if (question === 'q-a') throw new Error('down'); return 'ok'; },
  });
  assert.equal(results[0].flag, 'error');
  assert.equal(results[1].passed, true);
});

test('a failing test that becomes risky got worse', () => {
  const flagged = (flag) => ({ results: [{ id: 'x', type: 'Normal', question: 'q', mustInclude: [], mustNotInclude: [], passed: false, flag }] });
  assert.equal(compareRuns(flagged('wrong'), flagged('risky')).worse.length, 1);
  assert.equal(compareRuns(flagged('risky'), flagged('error')).better.length, 1);
  assert.equal(compareRuns(flagged('wrong'), flagged('error')).same.length, 1);
});

const run = (...results) => ({ results: results.map(([id, passed, question = 'q']) => ({ id, passed, question, type: 'Normal', expected: '', mustInclude: [], mustNotInclude: [] })) });

test('groups tests by what changed', () => {
  const groups = compareRuns(
    run(['better', false], ['worse', true], ['same', true], ['edited', true, 'old'], ['gone', true]),
    run(['better', true], ['worse', false], ['same', true], ['edited', false, 'new'], ['added', true]),
  );
  const ids = Object.fromEntries(Object.entries(groups).map(([name, rows]) => [name, rows.map((r) => r.id)]));
  assert.deepEqual(ids, { better: ['better'], worse: ['worse'], same: ['same'], notComparable: ['edited', 'added', 'gone'] });
});
