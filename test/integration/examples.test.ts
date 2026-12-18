import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mainContainer } from '../../src/docker.js';
import { configFile } from '../../src/paths.js';
import { run } from '../../src/run.js';
import { PLAYGROUND, removeLabelled, useRealSecrets, useStubTools } from './helpers.js';
import { Terminal } from './terminal.js';

const examples = join(import.meta.dirname, '..', '..', 'examples');
const name = `test-ex-${Math.random().toString(36).slice(2, 7)}`;
let terminal: Terminal | undefined;

beforeAll(async () => {
  useRealSecrets();
  await useStubTools();
});
afterAll(() => {
  terminal?.close();
  removeLabelled(name);
});

describe('the example devcontainer configs', () => {
  it.each([
    ['image', 'image'],
    ['compose', 'dockerComposeFile'],
  ])('%s is a config the devcontainer CLI reads', async (example, key) => {
    const result = await run('devcontainer', ['read-configuration', '--workspace-folder', join(examples, example)]);
    const { configuration } = JSON.parse(result.stdout) as { configuration: Record<string, unknown> };
    expect(configuration[key]).toBeDefined();
    expect(configuration.remoteUser).toBe('node');
  });
});

describe('the example dotfiles', () => {
  it('install in a new pen, and installing again changes nothing', async () => {
    const dotfiles = join(mkdtempSync(join(tmpdir(), 'pen-dotfiles-')), 'dotfiles');
    cpSync(join(examples, 'dotfiles'), dotfiles, { recursive: true });
    writeFileSync(configFile(), JSON.stringify({ dotfiles: { path: dotfiles } }));

    terminal = Terminal.open(`pen-test-${name}`, ['new', PLAYGROUND, name, '--from', 'simple']);
    await terminal.waitFor('stub claude is open');
    expect(terminal.screen()).toContain('installing your dotfiles...');

    const container = (await mainContainer(name))!.id;
    const inPen = (script: string) =>
      execFileSync('docker', ['exec', '-u', 'node', '-e', 'CLAUDE_CONFIG_DIR=/home/node/.claude', container, 'sh', '-c', script], {
        encoding: 'utf8',
      }).trim();
    expect(inPen('readlink ~/.gitconfig')).toBe('/home/node/dotfiles/gitconfig');
    expect(inPen('readlink ~/.claude/CLAUDE.md')).toBe('/home/node/dotfiles/claude/CLAUDE.md');
    expect(inPen('test -f ~/.claude/settings.json && ! test -L ~/.claude/settings.json && cat ~/.claude/settings.json')).toContain('"model"');
    expect(inPen('cd /workspaces/pen-playground && git config user.name')).toBe('Your Name');
    expect(inPen('grep -c bashrc.mine ~/.bashrc')).toBe('1');

    // Again: the same links, still one line in .bashrc, and settings.json left as it is.
    inPen('echo "{}" > ~/.claude/settings.json && cd ~/dotfiles && ./install.sh');
    expect(inPen('grep -c bashrc.mine ~/.bashrc')).toBe('1');
    expect(inPen('cat ~/.claude/settings.json')).toBe('{}');
    expect(spawnSync('docker', ['exec', '-u', 'node', container, 'bash', '-ic', 'alias gs'], { encoding: 'utf8' }).stdout).toContain(
      'git status --short',
    );
  }, 600_000);
});
