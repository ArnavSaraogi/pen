import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenError } from '../../src/errors.js';
import {
  HIDDEN,
  LineWriter,
  RunError,
  addSecret,
  formatCommand,
  redact,
  run,
  setVerbose,
} from '../../src/run.js';

const token = 'not-a-real-token-0123456789abcdef';
addSecret(token);

let stderr = '';
beforeEach(() => {
  stderr = '';
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});
afterEach(() => {
  setVerbose(false);
  vi.restoreAllMocks();
});

describe('redact', () => {
  it('hides registered tokens wherever they appear', () => {
    expect(redact(`a ${token} b ${token}`)).toBe(`a ${HIDDEN} b ${HIDDEN}`);
  });

  it('hides anything shaped like a GitHub or Anthropic token, registered or not', () => {
    const shapes = [
      'ghp_' + 'a'.repeat(36),
      'github_pat_' + 'B1_'.repeat(25),
      'sk-ant-oat01-' + 'x-Y_'.repeat(20),
    ];
    for (const shape of shapes) expect(redact(`token=${shape} end`)).toBe(`token=${HIDDEN} end`);
  });

  it("ignores values too short to be tokens, so it doesn't hide ordinary words", () => {
    addSecret('abc');
    expect(redact('abc')).toBe('abc');
  });
});

describe('formatCommand', () => {
  it('quotes arguments the shell would split, and hides tokens', () => {
    expect(formatCommand('git', ['commit', '-m', "it's done"])).toBe(`git commit -m 'it'\\''s done'`);
    expect(formatCommand('devcontainer', ['exec', '--remote-env', `GH_TOKEN=${token}`])).toBe(
      `devcontainer exec --remote-env GH_TOKEN=${HIDDEN}`,
    );
  });
});

describe('LineWriter', () => {
  it('hides a token split across chunks', () => {
    let out = '';
    const writer = new LineWriter((text) => (out += text));
    writer.write(`token: ${token.slice(0, 10)}`);
    writer.write(`${token.slice(10)}\nnext`);
    writer.flush();
    expect(out).toBe(`token: ${HIDDEN}\nnext\n`);
    expect(out).not.toContain(token.slice(0, 10));
  });
});

describe('run', () => {
  it('captures output', async () => {
    const result = await run('git', ['--version']);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^git version/);
  });

  it('shows nothing without --verbose', async () => {
    await run('git', ['--version']);
    expect(stderr).toBe('');
  });

  it('with --verbose, shows the command and its output, with tokens hidden', async () => {
    setVerbose(true);
    const result = await run('git', ['-c', `pen.test=${token}`, 'config', '--get', 'pen.test']);
    expect(result.stdout.trim()).toBe(token);
    expect(stderr).toContain(`$ git -c pen.test=${HIDDEN} config --get pen.test`);
    expect(stderr).toContain(`${HIDDEN}\n`);
    expect(stderr).not.toContain(token);
  });

  it('writes the command and output to a log file, with tokens hidden', async () => {
    const log = join(mkdtempSync(join(tmpdir(), 'pen-run-')), 'build.log');
    await run('git', ['-c', `pen.test=${token}`, 'config', '--get', 'pen.test'], { logFile: log });
    const text = readFileSync(log, 'utf8');
    expect(text).toContain(`$ git -c pen.test=${HIDDEN} config --get pen.test`);
    expect(text).not.toContain(token);
  });

  it('throws a RunError with tokens hidden when the program fails', async () => {
    const failure = run('git', [token]);
    await expect(failure).rejects.toBeInstanceOf(RunError);
    const error = (await failure.catch((e: unknown) => e)) as RunError;
    expect(error.result.code).not.toBe(0);
    expect(error.message).toContain(HIDDEN);
    expect(error.message).not.toContain(token);
    expect(error.hint).toContain('--verbose');
  });

  it("doesn't throw when check is false", async () => {
    const result = await run('git', ['not-a-command'], { check: false });
    expect(result.code).not.toBe(0);
  });

  it('says how to fix a missing program', async () => {
    const failure = run('docker', ['version'], { env: { PATH: '/nonexistent' } });
    await expect(failure).rejects.toBeInstanceOf(PenError);
    await expect(failure).rejects.toThrow("docker isn't installed, or isn't on your PATH.");
  });

  it('sends input on stdin', async () => {
    const result = await run('git', ['hash-object', '--stdin'], { input: 'hello\n' });
    expect(result.stdout.trim()).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });
});
