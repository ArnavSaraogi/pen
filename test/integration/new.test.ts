import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mainContainer, runningPens } from '../../src/docker.js';
import { buildLog, configFile, logFile } from '../../src/paths.js';
import { agentDir, penDir, readRecord } from '../../src/record.js';
import { PLAYGROUND, labelled, makeDotfiles, removeLabelled, useRealSecrets, useStubTools } from './helpers.js';
import { PEN, Terminal } from './terminal.js';

const suffix = Math.random().toString(36).slice(2, 7);
const made: string[] = [];
const terminals: Terminal[] = [];

beforeAll(async () => {
  useRealSecrets();
  await useStubTools();
});
afterAll(() => {
  for (const terminal of terminals) terminal.close();
  for (const name of made) {
    try {
      removeLabelled(name);
    } catch (error) {
      console.error(`couldn't clean up ${name}:`, error);
    }
  }
});

function pen(...args: string[]) {
  return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

function open(name: string, args: string[]): Terminal {
  made.push(name);
  const terminal = Terminal.open(`pen-test-${name}`, args);
  terminals.push(terminal);
  return terminal;
}

function stubCalls(name: string): { args: string[]; cwd: string; tty: boolean; env: Record<string, string> }[] {
  const file = join(agentDir(name), 'stub-calls.jsonl');
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
}

async function helperStatus(name: string): Promise<number> {
  const container = await mainContainer(name);
  return spawnSync('docker', ['exec', container!.id, '/opt/pen/bin/pen-helper', 'status']).status ?? -1;
}

async function until(check: () => Promise<boolean> | boolean, seconds = 20): Promise<void> {
  const deadline = Date.now() + seconds * 1000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

describe('pen new', () => {
  const name = `test-new-${suffix}`;
  let terminal: Terminal;

  it('clones, builds and opens Claude in the terminal, without prompts', async () => {
    terminal = open(name, ['new', PLAYGROUND, name, '--from', 'simple']);
    const screen = await terminal.waitFor('stub claude is open');
    expect(screen).toContain(`cloning ${PLAYGROUND} (simple)`);
    expect(screen).toContain('building the container');
    expect(screen).toContain('starting Claude...');

    const [call] = stubCalls(name);
    expect(call?.args).toEqual(['--dangerously-skip-permissions', '--settings', '{"skipDangerousModePermissionPrompt":true}']);
    expect(call?.tty).toBe(true);
    expect(call?.cwd).toBe('/workspaces/pen-playground');
    expect(call?.env).toMatchObject({
      CLAUDE_CONFIG_DIR: '/home/node/.claude',
      DISABLE_AUTOUPDATER: '1',
      GH_TOKEN: '[set]',
    });
    expect(call?.env.CLAUDE_CODE_OAUTH_TOKEN ?? call?.env.ANTHROPIC_API_KEY).toBe('[set]');
    expect(call?.env.PATH?.startsWith('/opt/pen/bin:')).toBe(true);

    const record = readRecord(name);
    expect(record).toMatchObject({ name, repo: PLAYGROUND, startBranch: 'simple', image: `pen-${name}` });
    expect(readFileSync(logFile(), 'utf8')).toContain(`created pen ${name} from ${PLAYGROUND} (simple)`);
    expect(await helperStatus(name)).toBe(0);
  }, 600_000);

  it('stops Claude when its terminal closes, even when Claude ignores the hangup', async () => {
    terminal.close();
    await until(async () => (await helperStatus(name)) === 1);
    // The container keeps running (idle).
    expect((await mainContainer(name))?.state).toBe('running');
  }, 60_000);

  it('refuses a name that is already used, and changes nothing', () => {
    const result = pen('new', PLAYGROUND, name);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`the name ${name} is already used on this machine.`);
  });

  it('refuses more running pens than maxRunning allows, before making anything', async () => {
    // Other test files may have pens running too; allow exactly as many as run now.
    const running = (await runningPens()).length;
    expect(running).toBeGreaterThanOrEqual(1);
    writeFileSync(configFile(), JSON.stringify({ maxRunning: running }));
    try {
      const other = `test-max-${suffix}`;
      made.push(other);
      const result = pen('new', PLAYGROUND, other, '--from', 'simple');
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/\d+ pens? (is|are) running, the most maxRunning in config.json allows\./);
      expect(existsSync(penDir(other))).toBe(false);
    } finally {
      writeFileSync(configFile(), '{}');
    }
  });

  it("refuses a branch that doesn't exist, or a repo it can't reach, before making anything", () => {
    const missing = `test-missing-${suffix}`;
    let result = pen('new', PLAYGROUND, missing, '--from', 'no-such-branch');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${PLAYGROUND} has no branch no-such-branch on GitHub.`);
    result = pen('new', `${PLAYGROUND}-nope`, missing);
    expect(result.stderr).toContain("can't find");
    expect(existsSync(penDir(missing))).toBe(false);
  });
});

describe('pen new when a step fails', () => {
  it('shows the error and the build log, and removes what it made', async () => {
    const name = `test-fail-${suffix}`;
    made.push(name);
    const dotfiles = makeDotfiles();
    writeFileSync(join(dotfiles, 'install.sh'), '#!/bin/sh\necho "dotfiles going wrong"\nexit 3\n');
    writeFileSync(configFile(), JSON.stringify({ dotfiles: { path: dotfiles } }));
    try {
      const result = pen('new', PLAYGROUND, name, '--from', 'simple');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('building the container failed');
      expect(result.stderr).toContain(buildLog(name));
      expect(readFileSync(buildLog(name), 'utf8')).toContain('dotfiles going wrong');
      expect(existsSync(penDir(name))).toBe(false);
      expect(labelled(name)).toEqual({ containers: [], images: [], volumes: [], networks: [] });
    } finally {
      writeFileSync(configFile(), '{}');
    }
  }, 600_000);
});

describe('pen new interrupted', () => {
  it('leaves the pen for pen resume when Ctrl-C is pressed', async () => {
    const name = `test-int-${suffix}`;
    const terminal = open(name, ['new', PLAYGROUND, name]);
    await terminal.waitFor('building the container');
    terminal.keys('C-c');
    const screen = await terminal.waitFor('PEN_EXIT=');
    expect(screen).toContain(`Run \`pen resume ${name}\` to finish it`);
    expect(screen).toContain('PEN_EXIT=130');
    expect(readRecord(name)?.name).toBe(name);
    expect(readFileSync(logFile(), 'utf8')).toContain(`pen new for ${name} was interrupted`);
  }, 600_000);
});
