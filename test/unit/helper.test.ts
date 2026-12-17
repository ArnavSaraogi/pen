import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { HELPER_SCRIPT, HELPER_VERSION, markChecked, updateIsDue } from '../../src/tools.js';

let dir: string;
let script: string;
let record: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pen-helper-'));
  script = join(dir, 'pen-helper');
  record = join(dir, 'record', 'agent');
  writeFileSync(script, HELPER_SCRIPT, { mode: 0o755 });
});

function helper(...args: string[]) {
  return spawnSync(script, args, { env: { ...process.env, PEN_HELPER_RECORD: record }, encoding: 'utf8' });
}

async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
  expect(check()).toBe(true);
}

function start(...program: string[]) {
  const child = spawn(script, ['run', ...program], {
    env: { ...process.env, PEN_HELPER_RECORD: record },
    stdio: 'ignore',
  });
  const exited = new Promise<NodeJS.Signals | null>((resolve) => child.on('exit', (_code, signal) => resolve(signal)));
  return { child, exited };
}

describe("pen's helper", () => {
  it('reports its version', () => {
    expect(helper('version').stdout.trim()).toBe(String(HELPER_VERSION));
  });

  it('reports nothing running before anything was started', () => {
    expect(helper('status').status).toBe(1);
    expect(helper('stop').status).toBe(0);
  });

  it('records the program it becomes, and stops it with a hangup', async () => {
    const { child, exited } = start('sleep', '30');
    await until(() => existsSync(record));
    // The helper becomes the program, so the recorded process is the program itself.
    expect(readFileSync(record, 'utf8').split(' ')[0]).toBe(String(child.pid));
    expect(helper('status').status).toBe(0);

    expect(helper('stop').status).toBe(0);
    expect(await exited).toBe('SIGHUP');
    expect(helper('status').status).toBe(1);
  });

  it("refuses to start a second program while the first is running", async () => {
    const { exited } = start('sleep', '30');
    await until(() => helper('status').status === 0);
    const second = helper('run', 'true');
    expect(second.status).toBe(75);
    expect(second.stderr).toContain('already running');
    helper('stop');
    await exited;
  });

  it("isn't fooled by a recycled process ID", () => {
    // A live process (this one) with the wrong start time, as after a restart.
    spawnSync('mkdir', ['-p', join(dir, 'record')]);
    writeFileSync(record, `${process.pid} 1\n`);
    expect(helper('status').status).toBe(1);
  });

  it('escalates to TERM and KILL for a program that ignores hangups', async () => {
    const { exited } = start('sh', '-c', 'trap "" HUP; while :; do sleep 0.1; done');
    await until(() => helper('status').status === 0);
    expect(helper('stop').status).toBe(0);
    expect(await exited).toBe('SIGTERM');
  });
});

describe('the daily tools check', () => {
  it('is due without a mark, and not again until a day has passed', () => {
    const now = new Date();
    expect(updateIsDue(now)).toBe(true);
    markChecked(now);
    expect(updateIsDue(new Date(now.getTime() + 23 * 3600_000))).toBe(false);
    expect(updateIsDue(new Date(now.getTime() + 24 * 3600_000))).toBe(true);
  });
});
