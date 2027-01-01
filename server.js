import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { compareRuns } from './src/compare.js';
import { runTests } from './src/runner.js';
import { summarise } from './src/scoring.js';
import { AGENTS, createSimulatedAgent } from './src/simulated-agent.js';
import { createStore } from './src/store.js';

const MAX_BODY = 100_000;
const PAGES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(req) {
  // Browsers cannot send this type to another site without permission.
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send the request as JSON.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) throw new HttpError(413, 'The request is too large.');
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request is not valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'The request must be a JSON object.');
  return body;
}

const isText = (value, max = 500) => typeof value === 'string' && value.trim() !== '' && value.length <= max;
const isPhraseList = (value) => Array.isArray(value) && value.length <= 20 && value.every((phrase) => isText(phrase, 200));

function readTest(existing, body) {
  const { question, expected, mustInclude, mustNotInclude, approved } = body;
  if (!isText(question)) throw new HttpError(400, 'Write a question of up to 500 characters.');
  if (!isText(expected)) throw new HttpError(400, 'Write the expected behaviour in up to 500 characters.');
  if (!Array.isArray(mustInclude) || mustInclude.length > 20 || !mustInclude.every((options) => isPhraseList(options) && options.length > 0)) {
    throw new HttpError(400, 'The "must say" phrases are not valid.');
  }
  if (!isPhraseList(mustNotInclude)) throw new HttpError(400, 'The "must not say" phrases are not valid.');
  if (mustInclude.length + mustNotInclude.length === 0) throw new HttpError(400, 'Add at least one phrase to check, or the test would always pass.');
  if (typeof approved !== 'boolean') throw new HttpError(400, 'Approved must be true or false.');
  return { id: existing.id, type: existing.type, question: question.trim(), expected: expected.trim(), mustInclude, mustNotInclude, approved };
}

const withoutResults = ({ results, ...run }) => run;

export function createApp({ stateDir = fileURLToPath(new URL('./var', import.meta.url)), delayMs } = {}) {
  const store = createStore(stateDir);
  let current = null; // The run in progress, or the last one that failed.

  const findRun = (id) => {
    const run = current?.id === id ? current : store.runs().find((item) => item.id === id);
    if (!run) throw new HttpError(404, 'Run not found.');
    return run;
  };

  function startRun({ agentId, threshold }) {
    const agent = AGENTS.find((item) => item.id === agentId);
    if (!agent) throw new HttpError(400, 'Choose an agent from the list.');
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) throw new HttpError(400, 'The pass mark must be a whole number from 1 to 100.');
    if (current?.status === 'running') throw new HttpError(409, 'Another run is still in progress.');
    const tests = store.tests().filter((test) => test.approved);
    if (tests.length === 0) throw new HttpError(400, 'Approve at least one test first.');

    const run = { id: randomUUID(), agent, threshold, startedAt: new Date().toISOString(), status: 'running', done: 0, total: tests.length };
    current = run;
    runTests({ tests, ask: createSimulatedAgent(agentId, { delayMs }), onProgress: (done) => { run.done = done; } })
      .then((results) => {
        store.addRun({ ...run, status: 'finished', finishedAt: new Date().toISOString(), summary: summarise(results, threshold), results });
        current = null;
      })
      .catch((error) => {
        console.error('Run failed:', error);
        run.status = 'failed';
        run.error = 'The run stopped before it could be saved. See the terminal for details.';
      });
    return run;
  }

  async function handleApi(req, url) {
    const route = `${req.method} ${url.pathname}`;
    const runs = store.runs();
    if (route === 'GET /api/agents') {
      return [200, AGENTS.map((agent) => {
        const latest = runs.findLast((run) => run.agent.id === agent.id);
        return { ...agent, latestRun: latest ? withoutResults(latest) : null };
      })];
    }
    if (route === 'GET /api/tests') return [200, store.tests()];
    if (route === 'GET /api/runs') return [200, runs.map(withoutResults).reverse()];
    if (route === 'GET /api/runs/current') return [200, current];
    if (route === 'POST /api/runs') return [202, startRun(await readJson(req))];
    if (route === 'GET /api/compare') {
      const [before, after] = ['before', 'after'].map((name) => findRun(url.searchParams.get(name)));
      if (!before.results || !after.results) throw new HttpError(409, 'Wait for the run to finish.');
      return [200, { before: withoutResults(before), after: withoutResults(after), groups: compareRuns(before, after) }];
    }
    const [, resource, id] = url.pathname.match(/^\/api\/(runs|tests)\/([\w-]+)$/) ?? [];
    if (resource === 'runs' && req.method === 'GET') return [200, findRun(id)];
    if (resource === 'tests' && req.method === 'PUT') {
      const existing = store.tests().find((test) => test.id === id);
      if (!existing) throw new HttpError(404, 'Test not found.');
      const test = readTest(existing, await readJson(req));
      store.saveTest(test);
      return [200, test];
    }
    throw new HttpError(404, 'Not found.');
  }

  return http.createServer(async (req, res) => {
    const reply = (status, type, body) => {
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
      });
      res.end(body);
    };
    const replyJson = (status, body) => reply(status, 'application/json; charset=utf-8', JSON.stringify(body));
    try {
      // Stops another website from reaching this server through its own domain name.
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) throw new HttpError(403, 'Open this app on localhost.');
      const url = URL.parse(req.url, 'http://localhost');
      if (!url) throw new HttpError(404, 'Not found.');
      if (url.pathname.startsWith('/api/')) {
        replyJson(...await handleApi(req, url));
        return;
      }
      const page = req.method === 'GET' ? PAGES[url.pathname] : undefined;
      if (!page) throw new HttpError(404, 'Not found.');
      reply(200, page[1], await readFile(new URL(`./public/${page[0]}`, import.meta.url)));
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      const known = error instanceof HttpError;
      replyJson(known ? error.status : 500, { error: known ? error.message : 'Something went wrong. See the terminal for details.' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4180);
  createApp().listen(port, '127.0.0.1', () => console.log(`AgentCheck practice sample: http://localhost:${port}`));
}
