import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenError } from '../errors/index.js';
import { HIDDEN_TOKEN, addTokenToHide } from '../hide-tokens/index.js';
import { RunError, formatCommand, runProgram } from './run-program.js';
import { setVerbosity, Verbosity } from '../verbosity/index.js';
import { Program } from './types.js';

const token = 'not-a-real-token-0123456789abcdef';
addTokenToHide(token);

let stderr = '';
beforeEach(() => {
    stderr = '';
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        stderr += String(chunk);
        return true;
    });
});
afterEach(() => {
    setVerbosity(Verbosity.Quiet);
    vi.restoreAllMocks();
});

describe('formatCommand', () => {
    it('quotes arguments the shell would split, and hides tokens', () => {
        expect(formatCommand({ program: 'git', args: ['commit', '-m', "it's done"] })).toBe(
            `git commit -m 'it'\\''s done'`,
        );
        expect(formatCommand({ program: 'devcontainer', args: ['exec', '--remote-env', `GH_TOKEN=${token}`] })).toBe(
            `devcontainer exec --remote-env GH_TOKEN=${HIDDEN_TOKEN}`,
        );
    });
});

describe('runProgram', () => {
    it('captures output', async () => {
        const output = await runProgram({ program: Program.Git, args: ['--version'] });
        expect(output.exitCode).toBe(0);
        expect(output.stdout).toMatch(/^git version/);
    });

    it('shows nothing without --verbose', async () => {
        await runProgram({ program: Program.Git, args: ['--version'] });
        expect(stderr).toBe('');
    });

    it('with --verbose, shows the command and its output, with tokens hidden', async () => {
        setVerbosity(Verbosity.Verbose);
        const output = await runProgram({
            program: Program.Git,
            args: ['-c', `pen.test=${token}`, 'config', '--get', 'pen.test'],
        });
        expect(output.stdout.trim()).toBe(token);
        expect(stderr).toContain(`$ git -c pen.test=${HIDDEN_TOKEN} config --get pen.test`);
        expect(stderr).toContain(`${HIDDEN_TOKEN}\n`);
        expect(stderr).not.toContain(token);
    });

    it('hides a token split across two chunks of output', async () => {
        setVerbosity(Verbosity.Verbose);
        const script = `!printf %s ${token.slice(0, 16)}; sleep 0.2; printf '%s\\n' ${token.slice(16)}`;
        const output = await runProgram({ program: Program.Git, args: ['-c', `alias.split=${script}`, 'split'] });
        expect(output.stdout.trim()).toBe(token);
        expect(stderr).toContain(`${HIDDEN_TOKEN}\n`);
        expect(stderr).not.toContain(token);
    });

    it('writes the command and output to a log file, with tokens hidden', async () => {
        const logFile = join(mkdtempSync(join(tmpdir(), 'pen-run-')), 'build.log');
        await runProgram({
            program: Program.Git,
            args: ['-c', `pen.test=${token}`, 'config', '--get', 'pen.test'],
            logFile,
        });
        const text = readFileSync(logFile, 'utf8');
        expect(text).toContain(`$ git -c pen.test=${HIDDEN_TOKEN} config --get pen.test`);
        expect(text).not.toContain(token);
    });

    it('throws a RunError with tokens hidden when the program fails', async () => {
        const failure = runProgram({ program: Program.Git, args: [token] });
        await expect(failure).rejects.toBeInstanceOf(RunError);
        const error = (await failure.catch((caught: unknown) => caught)) as RunError;
        expect(error.output.exitCode).not.toBe(0);
        expect(error.message).toContain(HIDDEN_TOKEN);
        expect(error.message).not.toContain(token);
        expect(error.hint).toContain('--verbose');
    });

    it("doesn't throw when failure is allowed", async () => {
        const output = await runProgram({ program: Program.Git, args: ['not-a-command'], isFailureAllowed: true });
        expect(output.exitCode).not.toBe(0);
    });

    it('says how to fix a missing program', async () => {
        const failure = runProgram({ program: Program.Docker, args: ['version'], env: { PATH: '/nonexistent' } });
        await expect(failure).rejects.toBeInstanceOf(PenError);
        await expect(failure).rejects.toThrow("docker isn't installed, or isn't on your PATH.");
    });

    it('sends input on stdin', async () => {
        const output = await runProgram({ program: Program.Git, args: ['hash-object', '--stdin'], input: 'hello\n' });
        expect(output.stdout.trim()).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    });

    it('runs the devcontainer CLI that comes with pen', async () => {
        const output = await runProgram({ program: Program.Devcontainer, args: ['--version'] });
        expect(output.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
    });
});
