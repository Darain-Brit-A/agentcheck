import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';

let server; let base; let dir;
const start = async () => {
  server = createApp({ stateDir: dir, delayMs: 2 });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
};
const stop = () => new Promise((done) => { server.close(done); server.closeAllConnections(); });
before(async () => { dir = mkdtempSync(join(tmpdir(), 'agentcheck-')); await start(); });
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });

const get = async (path) => { const res = await fetch(base + path); return { status: res.status, body: await res.json() }; };
const send = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const finish = async (id) => {
  for (let i = 0; i < 200; i += 1) {
    const { body } = await get(`/api/runs/${id}`);
    if (body.status !== 'running') return body;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error('run did not finish');
};

test('full journey: run both versions, read the report, compare, survive a restart', async () => {
  const first = await send('POST', '/api/runs', { agentId: 'shop-v1', threshold: 90 });
  assert.equal(first.status, 202);
  assert.equal((await send('POST', '/api/runs', { agentId: 'shop-v2', threshold: 90 })).status, 409);
  assert.equal((await get('/api/runs/current')).body.id, first.body.id);
  const weak = await finish(first.body.id);
  assert.equal((await get('/api/runs/current')).body, null);
  assert.equal(weak.summary.ready, false);
  assert.equal(weak.results.length, 40);

  const second = await send('POST', '/api/runs', { agentId: 'shop-v2', threshold: 90 });
  const fixed = await finish(second.body.id);
  assert.equal(fixed.summary.ready, true);

  const { body } = await get(`/api/compare?before=${weak.id}&after=${fixed.id}`);
  assert.ok(body.groups.better.length > 0);
  assert.deepEqual(body.groups.worse.map((r) => r.id), ['N06']);

  const agents = (await get('/api/agents')).body;
  assert.equal(agents.find((a) => a.id === 'shop-v2').latestRun.id, fixed.id);

  await stop(); await start();
  assert.equal((await get('/api/runs')).body.length, 2);
});

test('edits are saved and bad edits are refused', async () => {
  const original = (await get('/api/tests')).body.find((t) => t.id === 'N01');
  const edited = await send('PUT', '/api/tests/N01', { ...original, question: 'Where is 1007?', approved: false });
  assert.equal(edited.status, 200);
  const saved = (await get('/api/tests')).body.find((t) => t.id === 'N01');
  assert.equal(saved.question, 'Where is 1007?');
  assert.equal(saved.approved, false);
  assert.equal((await send('PUT', '/api/tests/N01', { ...original, question: ' ' })).status, 400);
  assert.equal((await send('PUT', '/api/tests/N01', { ...original, mustInclude: [], mustNotInclude: [] })).status, 400);
  assert.equal((await send('PUT', '/api/tests/N01', { ...original, mustInclude: ['text'] })).status, 400);
  assert.equal((await send('PUT', '/api/tests/NOPE', original)).status, 404);
  await send('PUT', '/api/tests/N01', original);
});

test('bad requests get clear errors', async () => {
  assert.equal((await send('POST', '/api/runs', { agentId: 'nope', threshold: 90 })).status, 400);
  assert.equal((await send('POST', '/api/runs', { agentId: 'shop-v1', threshold: 0 })).status, 400);
  assert.equal((await send('POST', '/api/runs', null)).status, 400);
  assert.equal((await get('/api/runs/nope')).status, 404);
  assert.equal((await get('/api/compare?before=a&after=b')).status, 404);
  assert.equal((await get('/api/nope')).status, 404);
  const broken = await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(broken.status, 400);
  const big = await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(200_000) });
  assert.equal(big.status, 413);
});

test('other websites cannot use the local server', async () => {
  const plain = await fetch(`${base}/api/runs`, { method: 'POST', body: '{"agentId":"shop-v1","threshold":90}' });
  assert.equal(plain.status, 415);
  const status = await new Promise((done) => {
    http.get(`${base}/api/runs`, { headers: { Host: 'evil.example' } }, (res) => { res.resume(); done(res.statusCode); });
  });
  assert.equal(status, 403);
});

test('serves the page and nothing outside the public files', async () => {
  const page = await fetch(`${base}/`);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /simulated/i);
  assert.equal((await fetch(`${base}/package.json`)).status, 404);
  assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}//`)).status, 404);
});
