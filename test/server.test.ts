import { test } from 'vitest';
import assert from 'node:assert/strict';
import http from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dataApi } from '../sandbox/data-api.ts';

test('the server loads, saves and protects the data files', async ({ onTestFinished }) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'praetor-'));
  await cp(new URL('../data', import.meta.url), dir, { recursive: true });
  const api = dataApi(dir);
  const server = http.createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  onTestFinished(async () => { server.close(); await rm(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = async () => (await fetch(`${base}/api/data`)).json();
  const put = (body: unknown, type = 'application/json') => fetch(`${base}/api/game`, { method: 'PUT', headers: { 'Content-Type': type }, body: JSON.stringify(body) });

  const { game } = await get();
  const edited = structuredClone(game.data);
  edited.parts[0].durability = 99;
  assert.equal((await put({ version: game.version, data: edited })).status, 200);
  assert.equal(JSON.parse(await readFile(path.join(dir, 'game.json'), 'utf8')).parts[0].durability, 99);

  assert.equal((await put({ version: game.version, data: edited })).status, 409, 'stale version');
  const { version } = (await get()).game;
  edited.parts[0].durability = 'x';
  assert.equal((await put({ version, data: edited })).status, 422, 'invalid data');
  assert.equal((await put({ version, data: edited }, 'text/plain')).status, 415);

  const status = await new Promise((r) => http.get(`${base}/api/data`, { headers: { Host: 'evil.example' } }, (res) => { res.resume(); r(res.statusCode); }));
  assert.equal(status, 403);

  await writeFile(path.join(dir, 'game.json'), '{ half');
  assert.match((await get()).game.errors[0], /isn't valid JSON/);
});
