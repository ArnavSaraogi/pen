import { renameSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mainContainer, penContainers } from '../../src/docker.js';
import { logFile } from '../../src/paths.js';
import { cloneDir, readRecord } from '../../src/record.js';
import { PLAYGROUND, removeLabelled, useRealSecrets, useStubTools } from './helpers.js';
import { PEN, Terminal } from './terminal.js';

const name = `test-ss-${Math.random().toString(36).slice(2, 7)}`;
const terminals: Terminal[] = [];

beforeAll(async () => {
  useRealSecrets();
  await useStubTools();
});
afterAll(() => {
  for (const terminal of terminals) terminal.close();
  removeLabelled(name);
});

function pen(...args: string[]) {
  return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

function open(label: string, args: string[]): Terminal {
  const terminal = Terminal.open(`pen-test-${name}-${label}`, args);
  terminals.push(terminal);
  return terminal;
}

async function helperStatus(): Promise<number> {
  const container = await mainContainer(name);
  return spawnSync('docker', ['exec', container!.id, '/opt/pen/bin/pen-helper', 'status']).status ?? -1;
}

const PROMPT = /pen-playground.*\$\s*$/m;

describe('pen shell and pen stop', () => {
  let claude: Terminal;

  it("pen stop won't stop a pen while Claude is working in it", async () => {
    claude = open('claude', ['new', PLAYGROUND, name, '--from', 'simple']);
    await claude.waitFor('stub claude is open');
    for (const args of [[name], ['--all']]) {
      const result = pen('stop', ...args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`Claude is working in ${name}, and stopping would stop it mid-task.`);
      expect(result.stderr).toContain('add --force');
    }
    expect((await mainContainer(name))?.state).toBe('running');
    expect(await helperStatus()).toBe(0);
  }, 600_000);

  it('pen shell opens a shell next to Claude, with the tokens and tools', async () => {
    const shell = open('shell', ['shell', name]);
    await shell.waitFor(PROMPT, 60);
    shell.type('clear; echo "IN=$PWD CFG=$CLAUDE_CONFIG_DIR"; command -v claude; command -v gh; test -n "$GH_TOKEN" && echo GH-TOKEN-SET');
    let screen = await shell.waitFor('GH-TOKEN-SET', 20);
    expect(screen).toContain('IN=/workspaces/pen-playground CFG=/home/node/.claude');
    expect(screen).toContain('/opt/pen/bin/claude');
    expect(screen).toContain('/opt/pen/bin/gh');

    // Ctrl-C stops what runs in the shell, not the shell.
    shell.type('sleep 30');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    shell.keys('C-c');
    shell.type('echo STILL-HERE; exit 4');
    screen = await shell.waitFor('PEN_EXIT=', 20);
    expect(screen).toContain('STILL-HERE');
    expect(screen).toContain('PEN_EXIT=4');
    expect(await helperStatus()).toBe(0);
  }, 120_000);

  it('pen stop --force has the helper stop Claude, then stops the container', async () => {
    const result = pen('stop', name, '--force');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`stopped ${name}\n`);
    expect((await claude.waitFor('PEN_EXIT=', 30))).toContain('PEN_EXIT=0');
    expect((await penContainers(name)).map((container) => container.state)).toEqual(['exited']);
    expect(readFileSync(logFile(), 'utf8')).toContain(`stopped pen ${name} (Claude was working, --force)`);

    const again = pen('stop', name);
    expect(again.status).toBe(0);
    expect(again.stdout).toBe(`${name} is already stopped.\n`);
    expect(pen('stop', '--all').stdout).toBe('No pens are running.\n');
  }, 60_000);

  it('pen shell starts a stopped container', async () => {
    const shell = open('restart', ['shell', name]);
    const screen = await shell.waitFor(PROMPT, 120);
    expect(screen).toContain('starting the container...');
    shell.type('exit');
    await shell.waitFor('PEN_EXIT=0', 20);
    expect((await mainContainer(name))?.state).toBe('running');
    expect(readRecord(name)?.image).toBe(`pen-${name}`);
  }, 180_000);

  it('pen stop --all stops every running pen', async () => {
    const result = pen('stop', '--all');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`stopped ${name}\n`);
    expect((await mainContainer(name))?.state).toBe('exited');
  }, 60_000);

  it('pen shell on a removed pen says to run pen resume first', () => {
    const clone = cloneDir(readRecord(name)!);
    renameSync(clone, `${clone}-gone`);
    try {
      const result = pen('shell', name);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`${name} is removed, so there's no container to open a shell in.`);
      expect(result.stderr).toContain(`pen resume ${name}`);
    } finally {
      renameSync(`${clone}-gone`, clone);
    }
  });

  it('asks for a name or --all, not both or neither', () => {
    for (const args of [[], [name, '--all']]) {
      const result = pen('stop', ...args);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('give the name of a pen to stop, or --all, but not both.');
    }
  });
});
