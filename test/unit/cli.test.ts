import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { commands } from '../../src/commands/index.js';
import { PenError } from '../../src/errors.js';
import { logFile } from '../../src/paths.js';
import { HIDDEN, isVerbose, setVerbose } from '../../src/run.js';

let stdout = '';
let stderr = '';

beforeEach(() => {
  stdout = '';
  stderr = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('pen --help and --version', () => {
  it('prints help with no arguments', async () => {
    expect(await main([])).toBe(0);
    expect(stdout).toContain('Usage: pen <command>');
  });

  it('prints help for --help and -h', async () => {
    expect(await main(['--help'])).toBe(0);
    expect(stdout).toContain('Usage: pen <command>');
    stdout = '';
    expect(await main(['-h'])).toBe(0);
    expect(stdout).toContain('Usage: pen <command>');
  });

  it("prints the package's version", async () => {
    expect(await main(['--version'])).toBe(0);
    expect(stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('refuses an unknown command, with a hint on stderr', async () => {
    expect(await main(['frobnicate'])).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toContain('unknown command "frobnicate"');
    expect(stderr).toContain('pen --help');
  });

  it('refuses an unknown option', async () => {
    expect(await main(['--nope'])).toBe(2);
    expect(stderr).toContain("Unknown option '--nope'");
  });
});

describe('errors and --verbose', () => {
  const token = 'ghp_' + 'Z'.repeat(36);
  commands.push({
    name: 'test-fail',
    usage: 'test-fail',
    summary: 'fails on purpose',
    positionals: { min: 0, max: 0 },
    run: async () => {
      throw new PenError(`the token ${token} was refused.`, 'Run `pen setup` to replace it.');
    },
  });
  commands.push({
    name: 'test-verbose',
    usage: 'test-verbose',
    summary: 'reports --verbose',
    positionals: { min: 0, max: 0 },
    run: async () => (isVerbose() ? 0 : 1),
  });

  afterEach(() => setVerbose(false));

  it('prints what went wrong and what to do next, and records it in pen.log, without tokens', async () => {
    expect(await main(['test-fail'])).toBe(1);
    expect(stderr).toBe(`pen: the token ${HIDDEN} was refused.\nRun \`pen setup\` to replace it.\n`);
    const log = readFileSync(logFile(), 'utf8');
    expect(log).toContain(`pen test-fail: error: the token ${HIDDEN} was refused.`);
    expect(log).not.toContain(token);
  });

  it("doesn't record usage mistakes in pen.log", async () => {
    const before = existsSync(logFile()) ? readFileSync(logFile(), 'utf8') : '';
    await main(['test-fail', 'extra']);
    expect(stderr).toContain('wrong number of arguments');
    expect(existsSync(logFile()) ? readFileSync(logFile(), 'utf8') : '').toBe(before);
  });

  it('takes --verbose before or after the command', async () => {
    expect(await main(['--verbose', 'test-verbose'])).toBe(0);
    setVerbose(false);
    expect(await main(['test-verbose', '--verbose'])).toBe(0);
    setVerbose(false);
    expect(await main(['test-verbose'])).toBe(1);
  });
});
