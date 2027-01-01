import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SAMPLE_TESTS = new URL('../data/tests.json', import.meta.url);

// Keeps edited tests and finished runs as JSON files. Catalyst Data Store would replace this later.
export function createStore(dir) {
  mkdirSync(dir, { recursive: true });
  const testsFile = join(dir, 'tests.json');
  const runsFile = join(dir, 'runs.json');

  const read = (file, fallback) => {
    if (!existsSync(file)) return fallback();
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`Cannot read ${file}: ${error.message}`);
    }
  };
  // Writes a full copy first, so a crash cannot leave half a file.
  const write = (file, value) => {
    writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
    renameSync(`${file}.tmp`, file);
  };

  let tests = read(testsFile, () => JSON.parse(readFileSync(SAMPLE_TESTS, 'utf8')));
  let runs = read(runsFile, () => []);

  return {
    tests: () => tests,
    runs: () => runs,
    saveTest(test) {
      const next = tests.map((item) => (item.id === test.id ? test : item));
      write(testsFile, next);
      tests = next;
    },
    addRun(run) {
      const next = [...runs, run];
      write(runsFile, next);
      runs = next;
    },
  };
}
