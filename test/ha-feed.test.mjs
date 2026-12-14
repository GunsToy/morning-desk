import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// These start the real server, so they need the dependencies; CI installs none and skips them.
const skip = await import('express').then(() => false, () => 'dependencies not installed');

async function start(t, port, env) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'md-ha-'));
  const config = path.join(dir, 'config.json');
  await fs.writeFile(config, JSON.stringify({ profiles: [{ id: 'home', name: 'Home' }] }));
  const server = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, ...env, CONFIG_PATH: config, PORT: String(port), HOST: '127.0.0.1' } });
  t.after(async () => { server.kill(); await fs.rm(dir, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('exit', reject); });
  return key => fetch(`http://127.0.0.1:${port}/api/ha/solar`, { headers: key === undefined ? {} : { 'x-ha-key': key } });
}

test('Home Assistant feed answers only with the right key', { skip }, async t => {
  const get = await start(t, 41871, { HA_KEY: 'right' });
  assert.equal((await get()).status, 401);
  assert.equal((await get('wrong')).status, 401);
  const ok = await get('right');
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { configured: false });
});

test('Home Assistant feed is off while HA_KEY is unset', { skip }, async t => {
  const get = await start(t, 41872, { HA_KEY: '' });
  assert.equal((await get('')).status, 401);
});
