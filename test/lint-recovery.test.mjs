import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

function fixture(t, script) {
  const directory = mkdtempSync(join(tmpdir(), 'socrates-guard-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const write = (file, text) => {
    const path = join(directory, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  mkdirSync(dirname(join(directory, script)), { recursive: true });
  copyFileSync(new URL(`../${script}`, import.meta.url), join(directory, script));
  return {
    write,
    read: (file) => readFileSync(join(directory, file), 'utf8'),
    run: (...args) =>
      spawnSync(process.execPath, [script, ...args], { cwd: directory, encoding: 'utf8' }),
  };
}

test('CSP guard suggests read-only repairs and fixes stale or missing artifacts', (t) => {
  const { write, read, run } = fixture(t, 'scripts/gen-csp-hashes.mjs');
  const nginx = 'ops/nginx/csp-spa.conf';
  write(nginx, 'stale\n');

  assert.equal(run().status, 1);
  const suggestion = run('--suggest');
  assert.equal(suggestion.status, 1);
  assert.ok(suggestion.stderr.includes(`${nginx}`));
  assert.ok(suggestion.stderr.includes('add_header Content-Security-Policy'));
  assert.equal(read(nginx), 'stale\n');

  const result = run('--fix');
  assert.equal(result.status, 0, result.stderr);
  assert.match(read(nginx), /add_header Content-Security-Policy/);
  assert.equal(run().status, 0);
  const secondFix = run('--fix');
  assert.equal(secondFix.status, 0, secondFix.stderr);
  assert.doesNotMatch(secondFix.stdout, /regenerated/);
});
