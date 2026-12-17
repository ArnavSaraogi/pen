import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tokenName } from '../../src/agents/claude.js';
import { checkDotfiles, checkTokens, atLeast } from '../../src/commands/doctor.js';
import { setup, type Prompter } from '../../src/commands/setup.js';
import { readConfig, readSecrets } from '../../src/config.js';
import { configDir, logFile } from '../../src/paths.js';

const oauth = 'sk-ant-oat01-' + 'o'.repeat(40);
const apiKey = 'sk-ant-api03-' + 'a'.repeat(40);
const github = 'github_pat_' + 'g'.repeat(40);

class Scripted implements Prompter {
  readonly interactive = false;
  questions: string[] = [];
  constructor(private answers: string[]) {}
  async ask(question: string) {
    this.questions.push(question);
    const answer = this.answers.shift();
    if (answer === undefined) throw new Error(`no answer for: ${question}`);
    return answer;
  }
  askHidden(question: string) {
    return this.ask(question);
  }
  close() {}
}

let stderr = '';
beforeEach(() => {
  rmSync(configDir(), { recursive: true, force: true });
  stderr = '';
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});
afterEach(() => vi.restoreAllMocks());

describe('pen setup', () => {
  it('saves both tokens, and no dotfiles when skipped', async () => {
    await setup(new Scripted([oauth, github, '']));
    expect(readSecrets()).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: oauth, GH_TOKEN: github });
    expect(readConfig()).toEqual({});
    expect(stderr).toContain('pen doctor');
  });

  it('never shows or logs a token', async () => {
    await setup(new Scripted([oauth, github, '']));
    expect(stderr).not.toContain(oauth);
    expect(stderr).not.toContain(github);
    const log = readFileSync(logFile(), 'utf8');
    expect(log).toContain('saved CLAUDE_CODE_OAUTH_TOKEN and GH_TOKEN in secrets.json');
    expect(log).not.toContain(oauth);
  });

  it('keeps current tokens on Enter, and replaces the Claude token with an API key', async () => {
    await setup(new Scripted([oauth, github, '']));
    const prompter = new Scripted(['', '', '']);
    await setup(prompter);
    expect(prompter.questions[0]).toContain('press Enter to keep it');
    expect(readSecrets()).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: oauth, GH_TOKEN: github });

    await setup(new Scripted([apiKey, '', '']));
    expect(readSecrets()).toEqual({ ANTHROPIC_API_KEY: apiKey, GH_TOKEN: github });
  });

  it('requires both tokens the first time', async () => {
    await expect(setup(new Scripted(['', github, '']))).rejects.toThrow('pen needs a Claude token');
    await expect(setup(new Scripted([oauth, '', '']))).rejects.toThrow('pen needs a GitHub token');
  });

  it("refuses something that isn't a Claude token", async () => {
    await expect(setup(new Scripted(['hello', github, '']))).rejects.toThrow("doesn't look like a Claude token");
  });

  it('saves a dotfiles folder that exists, and removes it with "none"', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
    await setup(new Scripted([oauth, github, folder]));
    expect(readConfig()).toEqual({ dotfiles: { path: folder } });
    await setup(new Scripted(['', '', 'none']));
    expect(readConfig()).toEqual({});
    await expect(setup(new Scripted(['', '', '/no/such/folder']))).rejects.toThrow("doesn't exist");
  });
});

describe('pen doctor', () => {
  it('compares versions', () => {
    expect(atLeast('2.53.0', '2.36')).toBe(true);
    expect(atLeast('2.36', '2.36')).toBe(true);
    expect(atLeast('2.35.9', '2.36')).toBe(false);
    expect(atLeast('22.12.0', '22.12')).toBe(true);
    expect(atLeast('22.9.0', '22.12')).toBe(false);
  });

  it('reports missing tokens without calling out', async () => {
    const results = await checkTokens({ config: {}, secrets: {} });
    expect(results.map((r) => r.status)).toEqual(['fail', 'fail']);
    expect(results[0]?.message).toBe('no GitHub token');
    expect(results[1]?.fix).toContain('claude setup-token');
  });

  it('warns that pens get plain Claude without dotfiles', async () => {
    const [result] = await checkDotfiles({ config: {}, secrets: {} });
    expect(result?.status).toBe('warn');
    expect(result?.message).toContain('plain Claude');
  });

  it('checks the dotfiles folder and its install script', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'pen-dotfiles-'));
    const config = { dotfiles: { path: folder } };
    expect((await checkDotfiles({ config, secrets: {} }))[0]?.message).toContain('has no install.sh');

    writeFileSync(join(folder, 'install.sh'), '#!/bin/sh\n');
    chmodSync(join(folder, 'install.sh'), 0o644);
    expect((await checkDotfiles({ config, secrets: {} }))[0]?.message).toContain("isn't executable");

    chmodSync(join(folder, 'install.sh'), 0o755);
    expect((await checkDotfiles({ config, secrets: {} }))[0]?.status).toBe('ok');

    const missing = { dotfiles: { path: join(folder, 'nope') } };
    expect((await checkDotfiles({ config: missing, secrets: {} }))[0]?.message).toContain("doesn't exist");

    mkdirSync(join(folder, 'sub'));
    const custom = { dotfiles: { path: folder, install: 'make install' } };
    expect((await checkDotfiles({ config: custom, secrets: {} }))[0]?.status).toBe('ok');
  });
});

describe('Claude tokens', () => {
  it('go in the right variable', () => {
    expect(tokenName(oauth)).toBe('CLAUDE_CODE_OAUTH_TOKEN');
    expect(tokenName(apiKey)).toBe('ANTHROPIC_API_KEY');
    expect(tokenName('ghp_x')).toBeUndefined();
  });
});
