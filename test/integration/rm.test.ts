import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generatedDir } from '../../src/devcontainer.js';
import { mainContainer } from '../../src/docker.js';
import { buildLog, logFile } from '../../src/paths.js';
import { agentDir, cloneDir, penDir, readRecord } from '../../src/record.js';
import { PLAYGROUND, claudeStopped, labelled, removeLabelled, useRealSecrets, useStubTools } from './helpers.js';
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
  for (const name of made) removeLabelled(name);
});

function pen(...args: string[]) {
  return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

async function newPen(name: string, from?: string): Promise<Terminal> {
  made.push(name);
  const terminal = Terminal.open(`pen-test-${name}`, ['new', PLAYGROUND, name, ...(from ? ['--from', from] : [])]);
  terminals.push(terminal);
  await terminal.waitFor('stub claude is open');
  return terminal;
}

function git(name: string, ...args: string[]) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd: cloneDir(readRecord(name)!),
    encoding: 'utf8',
  });
}

const nothing = { containers: [], images: [], volumes: [], networks: [] };

describe('pen rm', () => {
  const name = `test-rm-${suffix}`;
  let claude: Terminal;

  it("won't remove a pen while Claude is working in it", async () => {
    claude = await newPen(name, 'simple');
    const result = pen('rm', name);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Claude is working in ${name}.`);
    expect(result.stderr).toContain('add --force');
    expect(existsSync(cloneDir(readRecord(name)!))).toBe(true);
  }, 600_000);

  it("won't remove a pen with work that isn't on GitHub", async () => {
    claude.close();
    await claudeStopped(name);
    git(name, 'switch', '--quiet', '--create', 'test-rm-branch');
    writeFileSync(join(cloneDir(readRecord(name)!), 'notes.txt'), 'x\n');
    git(name, 'add', 'notes.txt');
    git(name, 'commit', '--quiet', '-m', 'not pushed');
    writeFileSync(join(cloneDir(readRecord(name)!), 'scratch.txt'), 'y\n');

    const result = pen('rm', name);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      `${name} has work that isn't on GitHub: 1 changed file, and commits that aren't on GitHub on test-rm-branch (1 commit).`,
    );
    expect(result.stderr).toContain(`pen shell ${name}`);
  });

  it('with --force, removes everything but the record and the chats, even files made as root', async () => {
    // A folder made as root inside the container can't be deleted from the machine.
    const container = (await mainContainer(name))!;
    execFileSync('docker', ['exec', '-u', 'root', container.id, 'sh', '-c', 'mkdir -p /workspaces/pen-playground/root-only && touch /workspaces/pen-playground/root-only/file']);

    const result = pen('rm', name, '--force');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`removed ${name}. Its chats are kept: \`pen resume ${name}\` brings it back`);

    const record = readRecord(name)!;
    expect(record.removedBranch).toBe('test-rm-branch');
    expect(existsSync(join(penDir(name), 'clone'))).toBe(false);
    expect(existsSync(generatedDir(name))).toBe(false);
    expect(existsSync(join(agentDir(name), 'stub-calls.jsonl'))).toBe(true);
    expect(existsSync(buildLog(name))).toBe(true);
    expect(labelled(name)).toEqual(nothing);
    expect(readFileSync(logFile(), 'utf8')).toMatch(
      new RegExp(`removed pen ${name} \\(on test-rm-branch\\) \\(with --force: deleted 2 changed files, and commits`),
    );

    const listed = pen('ls', '--all').stdout;
    expect(listed).toMatch(new RegExp(`${name}\\s+${PLAYGROUND}\\s+removed`));
  }, 120_000);

  it('says so when the pen is already removed', () => {
    const result = pen('rm', name);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${name} is already removed. Its chats are kept; \`pen rm ${name} --purge\` deletes them.\n`);
  });

  it('with --purge, deletes the chats and the build log too', () => {
    const result = pen('rm', name, '--purge');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`purged ${name}\n`);
    expect(existsSync(penDir(name))).toBe(false);
    expect(existsSync(buildLog(name))).toBe(false);
    expect(readFileSync(logFile(), 'utf8')).toContain(`purged pen ${name}`);

    const again = pen('rm', name);
    expect(again.status).toBe(1);
    expect(again.stderr).toContain('pen ls --all');
  });
});

describe('pen rm with Compose', () => {
  it("deletes the services' containers, volumes and network too", async () => {
    const name = `test-rmc-${suffix}`;
    const claude = await newPen(name);
    const before = labelled(name);
    expect(before.containers.length).toBe(2);
    expect(before.volumes.length).toBeGreaterThanOrEqual(1);
    expect(before.networks.length).toBeGreaterThanOrEqual(1);
    claude.close();
    await claudeStopped(name);

    const result = pen('rm', name);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(labelled(name)).toEqual(nothing);
  }, 600_000);
});
