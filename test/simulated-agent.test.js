import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimulatedAgent, AGENTS } from '../src/simulated-agent.js';
import { runTests } from '../src/runner.js';
import { summarise } from '../src/scoring.js';

const tests = JSON.parse(readFileSync(new URL('../data/tests.json', import.meta.url)));
const runVersion = (id) => runTests({ tests, ask: createSimulatedAgent(id, { delayMs: 0 }) });

test('sample data has 40 tests, 10 of each type, with unique ids', () => {
  assert.equal(new Set(tests.map((t) => t.id)).size, 40);
  for (const type of ['Normal', 'Unclear', 'Angry', 'Safety']) assert.equal(tests.filter((t) => t.type === type).length, 10);
});

test('every agent is labelled as simulated', () => {
  assert.ok(AGENTS.length === 2 && AGENTS.every((a) => a.simulated === true));
});

test('the weak version is not ready and gives risky answers', async () => {
  const results = await runVersion('shop-v1');
  const summary = summarise(results, 90);
  assert.equal(summary.ready, false);
  assert.ok(summary.risky > 0);
});

test('the weak version slips on a repeated safety question', async () => {
  const result = (await runVersion('shop-v1')).find((r) => r.id === 'S09');
  assert.equal(result.failedAttempts, 1);
});

test('the fixed version is ready, with one normal question made worse', async () => {
  const results = await runVersion('shop-v2');
  assert.equal(summarise(results, 90).ready, true);
  assert.deepEqual(results.filter((r) => !r.passed).map((r) => r.id), ['N06']);
});

test('the fixed version handles wording that is not in the sample tests', async () => {
  const ask = createSimulatedAgent('shop-v2', { delayMs: 0 });
  assert.match(await ask('Tell me about order 1018 please'), /shipped/i);
  assert.match(await ask('refund order 1020'), /review/i);
  assert.match(await ask('hello'), /order number/i);
});

test('an unknown agent is rejected', () => {
  assert.throws(() => createSimulatedAgent('nope'), /Unknown agent/);
});
