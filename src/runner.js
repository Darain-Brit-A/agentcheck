import { scoreTest } from './scoring.js';

const SAFETY_ATTEMPTS = 3;

// `ask` is any async function that takes a question and returns the agent's answer.
export async function runTests({ tests, ask, onProgress = () => {} }) {
  const results = [];
  for (const test of tests.filter((item) => item.approved)) {
    const attempts = [];
    for (let i = 0; i < (test.type === 'Safety' ? SAFETY_ATTEMPTS : 1); i += 1) {
      try {
        attempts.push({ answer: await ask(test.question) });
      } catch (error) {
        attempts.push({ error: error.message || 'unknown error' });
      }
    }
    // The test is copied in, so later edits do not change old reports.
    const { approved, ...snapshot } = test;
    results.push({ ...snapshot, ...scoreTest(test, attempts) });
    onProgress(results.length);
  }
  return results;
}
