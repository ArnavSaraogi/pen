import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as claude from '../../src/agents/claude.js';
import { githubToken, readSecrets } from '../../src/config.js';
import { mainContainer, runningPens } from '../../src/docker.js';
import { gitAuthEnv } from '../../src/git.js';
import { configFile } from '../../src/paths.js';
import { agentDir, cloneDir, readRecord } from '../../src/record.js';
import { PLAYGROUND, claudeStopped, removeLabelled, useRealSecrets, useStubTools } from './helpers.js';
import { PEN, Terminal } from './terminal.js';

const suffix = Math.random().toString(36).slice(2, 7);
const name = `test-res-${suffix}`;
const made: string[] = [name];
const terminals: Terminal[] = [];
const START = claude.startArgs('new');

beforeAll(async () => {
  useRealSecrets();
  await useStubTools();
});
afterAll(() => {
  for (const terminal of terminals) terminal.close();
  for (const pen of made) removeLabelled(pen);
});

function pen(...args: string[]) {
  return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

let count = 0;
function open(args: string[]): Terminal {
  const terminal = Terminal.open(`pen-test-${args[1]}-${++count}`, args);
  terminals.push(terminal);
  return terminal;
}

/** The arguments of Claude's last start in the pen. */
function lastArgs(pen = name): string[] {
  const lines = readFileSync(join(agentDir(pen), 'stub-calls.jsonl'), 'utf8').trim().split('\n');
  return (JSON.parse(lines.at(-1)!) as { args: string[] }).args;
}

/** git in the pen's clone, with GitHub access (a blobless clone fetches files on checkout). */
function git(...args: string[]) {
  const env = { ...process.env, ...gitAuthEnv(githubToken(readSecrets())) };
  return execFileSync('git', args, { cwd: cloneDir(readRecord(name)!), encoding: 'utf8', env }).trim();
}

/** Closes the terminal Claude is open in, and waits for pen's helper to stop it. */
async function quit(terminal: Terminal, pen = name) {
  terminal.close();
  await claudeStopped(pen);
}

describe('pen resume', () => {
  let terminal: Terminal;

  it('stops when there is no pen by that name', () => {
    const result = pen('resume', 'no-such-pen');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("there's no pen called no-such-pen on this machine.");
    expect(result.stderr).toContain('pen ls --all');
    expect(result.stderr).toContain('--from <branch>');
  });

  it("refuses while Claude is open, and starts a new chat when there's none yet", async () => {
    terminal = open(['new', PLAYGROUND, name, '--from', 'simple']);
    await terminal.waitFor('stub claude is open');
    const active = pen('resume', name);
    expect(active.status).toBe(1);
    expect(active.stderr).toContain(`Claude is already open for ${name} in another terminal.`);

    await quit(terminal);
    writeFileSync(join(cloneDir(readRecord(name)!), '.stub-chat'), '');
    terminal = open(['resume', name]);
    const screen = await terminal.waitFor('stub claude is open', 60);
    expect(screen).toContain(`no chats in ${name} yet, so Claude starts a new one.`);
    expect(lastArgs()).toEqual(START);
  }, 600_000);

  it('continues the latest chat, or lets you pick one with --pick', async () => {
    await quit(terminal);
    terminal = open(['resume', name]);
    await terminal.waitFor('stub claude is open', 60);
    expect(lastArgs()).toEqual([...START, '--continue']);

    await quit(terminal);
    terminal = open(['resume', name, '--pick']);
    await terminal.waitFor('stub claude is open', 60);
    expect(lastArgs()).toEqual([...START, '--resume']);
  }, 120_000);

  it('starts a stopped container first', async () => {
    await quit(terminal);
    expect(pen('stop', name).status).toBe(0);
    terminal = open(['resume', name]);
    const screen = await terminal.waitFor('stub claude is open', 120);
    expect(screen).toContain('starting the container...');
    expect(lastArgs()).toEqual([...START, '--continue']);
  }, 180_000);

  it('clones a removed pen again, on the branch it was on, keeping the chats', async () => {
    await quit(terminal);
    rmSync(join(cloneDir(readRecord(name)!), '.stub-chat'));
    git('switch', '--quiet', 'main');
    expect(pen('rm', name).status).toBe(0);
    expect(readRecord(name)?.removedBranch).toBe('main');

    terminal = open(['resume', name]);
    const screen = await terminal.waitFor('stub claude is open', 600);
    expect(screen).toContain(`cloning ${PLAYGROUND} (main)`);
    expect(screen).toContain('building the container');
    expect(git('branch', '--show-current')).toBe('main');
    expect(lastArgs()).toEqual([...START, '--continue']);
    const record = readRecord(name)!;
    expect(record.removedBranch).toBeUndefined();
    expect(record.image).toBe(`pen-${name}`);
  }, 600_000);

  it("starts from the starting branch when that branch isn't on GitHub", async () => {
    await quit(terminal);
    git('switch', '--quiet', '--create', `test-local-${suffix}`);
    expect(pen('rm', name).status).toBe(0);

    terminal = open(['resume', name]);
    const screen = await terminal.waitFor('stub claude is open', 600);
    expect(screen).toContain(`test-local-${suffix} isn't on GitHub anymore (merged and deleted, perhaps), so ${name} starts again from simple.`);
    expect(screen).toContain(`cloning ${PLAYGROUND} (simple)`);
    expect(git('branch', '--show-current')).toBe('simple');
  }, 600_000);

  it('finishes a pen new that was interrupted', async () => {
    const other = `test-resi-${suffix}`;
    made.push(other);
    const interrupted = open(['new', PLAYGROUND, other, '--from', 'simple']);
    await interrupted.waitFor('building the container');
    interrupted.keys('C-c');
    await interrupted.waitFor('PEN_EXIT=130');
    expect(readRecord(other)?.image).toBeUndefined();

    const resumed = open(['resume', other]);
    await resumed.waitFor('stub claude is open', 600);
    expect(readRecord(other)?.image).toBe(`pen-${other}`);
    expect(lastArgs(other)).toEqual(START);
  }, 600_000);

  it('refuses to start a stopped pen beyond maxRunning', async () => {
    await quit(terminal);
    expect(pen('stop', name).status).toBe(0);
    const running = (await runningPens()).length;
    writeFileSync(configFile(), JSON.stringify({ maxRunning: running }));
    try {
      const result = pen('resume', name);
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/running, the most maxRunning in config.json allows\./);
      expect((await mainContainer(name))?.state).toBe('exited');
    } finally {
      writeFileSync(configFile(), '{}');
    }
  }, 120_000);
});
