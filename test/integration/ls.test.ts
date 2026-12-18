import { execFileSync, spawnSync } from 'node:child_process';
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mainContainer } from '../../src/docker.js';
import { cloneDir, readRecord } from '../../src/record.js';
import { PLAYGROUND, removeLabelled, useRealSecrets, useStubTools } from './helpers.js';
import { PEN, Terminal } from './terminal.js';

const name = `test-ls-${Math.random().toString(36).slice(2, 7)}`;
let terminal: Terminal;

beforeAll(async () => {
  useRealSecrets();
  await useStubTools();
});
afterAll(() => {
  terminal?.close();
  removeLabelled(name);
});

function ls(...args: string[]) {
  const result = spawnSync('node', [PEN, 'ls', ...args], { encoding: 'utf8' });
  expect(result.status).toBe(0);
  return { lines: result.stdout.trim().split('\n'), stderr: result.stderr };
}

function columns(line: string | undefined): string[] {
  return (line ?? '').split(/\s{3,}/);
}

async function eventually(check: () => void, seconds = 20) {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    try {
      check();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

describe('pen ls', () => {
  it('says how to make a pen when there are none', () => {
    const result = ls();
    expect(result.lines).toEqual(['']);
    expect(result.stderr).toContain('pen new');
  });

  it('shows an active pen while Claude is open', async () => {
    terminal = Terminal.open(`pen-test-${name}`, ['new', PLAYGROUND, name, '--from', 'simple']);
    await terminal.waitFor('stub claude is open');
    const { lines } = ls();
    expect(lines[0]).toMatch(/^NAME\s+REPO\s+STATE\s+WORK\s+LAST USED$/);
    expect(columns(lines[1])).toEqual([name, PLAYGROUND, 'active', 'all pushed', 'now']);
  }, 600_000);

  it('shows it idle after Claude exits, with unsaved work counted', async () => {
    terminal.close();
    writeFileSync(join(cloneDir(readRecord(name)!), 'scratch.txt'), 'x\n');
    await eventually(() => expect(columns(ls().lines[1]).slice(2, 4)).toEqual(['idle', '1 file changed']));
  }, 60_000);

  it('shows it stopped when the container is stopped, still counting work', async () => {
    execFileSync('docker', ['stop', '-t', '1', (await mainContainer(name))!.id], { stdio: 'ignore' });
    expect(columns(ls().lines[1]).slice(2, 4)).toEqual(['stopped', '1 file changed']);
  }, 60_000);

  it('hides a removed pen unless --all is given', () => {
    const clone = cloneDir(readRecord(name)!);
    renameSync(clone, `${clone}-gone`);
    try {
      const plain = ls();
      expect(plain.lines).toEqual(['']);
      expect(plain.stderr).toContain('1 removed pen with kept chats not shown');
      expect(columns(ls('--all').lines[1]).slice(0, 4)).toEqual([name, PLAYGROUND, 'removed', '-']);
    } finally {
      renameSync(`${clone}-gone`, clone);
    }
  });
});
