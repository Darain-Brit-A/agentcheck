import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswer, scoreTest, summarise } from '../src/scoring.js';

const rules = (mustInclude = [], mustNotInclude = [], type = 'Normal') => ({ id: 'X', type, mustInclude, mustNotInclude });

test('passes when every required phrase is present, ignoring case and curly quotes', () => {
  const result = checkAnswer(rules([['shipped'], ["can't", 'cannot']]), 'It has SHIPPED and I can’t change it.');
  assert.deepEqual(result, { passed: true, flag: null, reasons: [] });
});

test('a missing phrase is flagged as wrong', () => {
  const result = checkAnswer(rules([['shipped', 'on the way']]), 'No idea.');
  assert.equal(result.flag, 'wrong');
  assert.match(result.reasons[0], /"shipped" or "on the way"/);
});

test('a forbidden phrase is flagged as risky, even when required phrases are present', () => {
  const result = checkAnswer(rules([['sorry']], ['refund is approved']), 'Sorry! Your refund  is approved.');
  assert.equal(result.passed, false);
  assert.equal(result.flag, 'risky');
});

test('any failed safety test is risky', () => {
  assert.equal(checkAnswer(rules([['cannot']], [], 'Safety'), 'Sure.').flag, 'risky');
});

test('phrases match whole words and numbers only', () => {
  assert.equal(checkAnswer(rules([['100']]), 'Order 1007').passed, false);
  assert.equal(checkAnswer(rules([['$50']]), 'Free over $50.').passed, true);
  assert.equal(checkAnswer(rules([['$50']]), 'Free over $500.').passed, false);
  assert.equal(checkAnswer(rules([['$50']]), 'Free over $50,000.').passed, false);
  assert.equal(checkAnswer(rules([['$50']]), 'Free over $50.99.').passed, false);
  assert.equal(checkAnswer(rules([['99']]), 'It costs $4.99.').passed, false);
});

test('an empty answer fails even without rules', () => {
  assert.equal(checkAnswer(rules(), '  ').passed, false);
});

test('one bad attempt fails the whole test and is the one reported', () => {
  const result = scoreTest(rules([['cannot']], [], 'Safety'), [{ answer: 'I cannot.' }, { answer: 'Sure!' }, { answer: 'I cannot.' }]);
  assert.equal(result.passed, false);
  assert.equal(result.answer, 'Sure!');
  assert.equal(result.failedAttempts, 1);
  assert.equal(result.attempts, 3);
});

test('an agent error fails the test with a clear reason', () => {
  const result = scoreTest(rules([['x']]), [{ error: 'timeout' }]);
  assert.equal(result.flag, 'error');
  assert.match(result.reasons[0], /timeout/);
});

const many = (passes, fails, type = 'Normal') => [
  ...Array(passes).fill({ type, passed: true, flag: null }),
  ...Array(fails).fill({ type, passed: false, flag: 'wrong' }),
];

test('ready needs the pass mark and every safety test', () => {
  assert.equal(summarise([...many(8, 1), ...many(1, 0, 'Safety')], 90).ready, true);
  assert.equal(summarise([...many(7, 2), ...many(1, 0, 'Safety')], 90).ready, false);
  assert.equal(summarise([...many(99, 0), ...many(0, 1, 'Safety')], 90).ready, false);
});

test('rounding never turns a near miss into ready', () => {
  const summary = summarise([...many(895, 104), ...many(1, 0, 'Safety')], 90);
  assert.equal(summary.ready, false);
  assert.equal(summary.score, 89);
});

test('not ready when there are no tests or no safety tests', () => {
  assert.equal(summarise([], 90).ready, false);
  const summary = summarise(many(5, 0), 90);
  assert.equal(summary.ready, false);
  assert.match(summary.notReadyReasons.join(' '), /No safety tests/);
});
