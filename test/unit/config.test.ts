import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { dotfiles, githubToken, readConfig, readSecrets, writeSecrets } from '../../src/config.js';
import { PenError } from '../../src/errors.js';
import { configDir, configFile, secretsFile } from '../../src/paths.js';
import { HIDDEN, redact } from '../../src/run.js';

function writeConfigText(text: string) {
  mkdirSync(dirname(configFile()), { recursive: true });
  writeFileSync(configFile(), text);
}

beforeEach(() => {
  rmSync(configDir(), { recursive: true, force: true });
});

describe('config.json', () => {
  it('means all defaults when missing', () => {
    expect(readConfig()).toEqual({});
    expect(dotfiles({})).toBeUndefined();
  });

  it('reads every setting, with install.sh as the default install command', () => {
    writeConfigText(JSON.stringify({ dotfiles: { path: '~/dotfiles' }, maxRunning: 3 }));
    const config = readConfig();
    expect(config.maxRunning).toBe(3);
    expect(dotfiles(config)).toEqual({ path: join(homedir(), 'dotfiles'), install: 'install.sh' });
  });

  it.each([
    ['{"maxrunning": 3}', 'unknown setting "maxrunning"'],
    ['{"maxRunning": 0}', '"maxRunning" should be a whole number'],
    ['{"maxRunning": "2"}', '"maxRunning" should be a whole number'],
    ['{"dotfiles": "~/dotfiles"}', '"dotfiles" should be an object'],
    ['{"dotfiles": {"path": "dotfiles"}}', '"dotfiles.path" should be an absolute path'],
    ['{"dotfiles": {"script": "x"}}', 'unknown setting "dotfiles.script"'],
    ['[1]', 'expected a JSON object'],
    ['{', "isn't valid JSON"],
  ])('refuses %s, saying what is wrong and how to fix it', (text, message) => {
    writeConfigText(text);
    expect(() => readConfig()).toThrow(PenError);
    expect(() => readConfig()).toThrow(message);
  });
});

describe('secrets.json', () => {
  it('is written readable only by you', () => {
    writeSecrets({ GH_TOKEN: 'secret-gh-value-123' });
    expect(statSync(secretsFile()).mode & 0o777).toBe(0o600);
    expect(statSync(configDir()).mode & 0o777).toBe(0o700);
    expect(JSON.parse(readFileSync(secretsFile(), 'utf8'))).toEqual({ GH_TOKEN: 'secret-gh-value-123' });
  });

  it('hides every value it reads from output and logs', () => {
    mkdirSync(configDir(), { recursive: true });
    writeFileSync(secretsFile(), JSON.stringify({ GH_TOKEN: 'read-back-value-456' }), { mode: 0o600 });
    expect(readSecrets().GH_TOKEN).toBe('read-back-value-456');
    expect(redact('x read-back-value-456 y')).toBe(`x ${HIDDEN} y`);
  });

  it('says to run pen setup when the GitHub token is missing', () => {
    expect(() => githubToken({})).toThrow("there's no GitHub token");
    try {
      githubToken({});
    } catch (error) {
      expect((error as PenError).hint).toContain('pen setup');
    }
  });

  it('refuses a value that is not a string', () => {
    mkdirSync(configDir(), { recursive: true });
    writeFileSync(secretsFile(), JSON.stringify({ GH_TOKEN: 5 }));
    expect(() => readSecrets()).toThrow('"GH_TOKEN" should be a string');
  });
});
