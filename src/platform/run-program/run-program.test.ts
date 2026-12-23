import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HIDDEN_TOKEN, addTokenToHide } from '../hide-tokens/index.js';
import { ProgramMissingError, RunError, formatCommand, runProgram } from './run-program.js';
import { setVerbosity, Verbosity } from '../verbosity/index.js';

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
        expect(formatCommand({ program: 'docker', args: ['exec', '--env', `GH_TOKEN=${token}`] })).toBe(
            `docker exec --env GH_TOKEN=${HIDDEN_TOKEN}`,
        );
    });
});

describe('runProgram', () => {
    it('with --verbose, shows the command and its output, with tokens hidden', async () => {
        setVerbosity(Verbosity.Verbose);
        const output = await runProgram({
            program: 'git',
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
        const output = await runProgram({ program: 'git', args: ['-c', `alias.split=${script}`, 'split'] });
        expect(output.stdout.trim()).toBe(token);
        expect(stderr).toContain(`${HIDDEN_TOKEN}\n`);
        expect(stderr).not.toContain(token);
    });

    it('writes the command and output to a log file, with tokens hidden', async () => {
        const logFile = join(mkdtempSync(join(tmpdir(), 'pen-run-')), 'run.log');
        await runProgram({
            program: 'git',
            args: ['-c', `pen.test=${token}`, 'config', '--get', 'pen.test'],
            logFile,
        });
        const text = readFileSync(logFile, 'utf8');
        expect(text).toContain(`$ git -c pen.test=${HIDDEN_TOKEN} config --get pen.test`);
        expect(text).not.toContain(token);
    });

    it('throws a RunError with tokens hidden when the program fails', async () => {
        const failure = runProgram({ program: 'git', args: [token] });
        await expect(failure).rejects.toBeInstanceOf(RunError);
        const error = (await failure.catch((caught: unknown) => caught)) as RunError;
        expect(error.output.exitCode).not.toBe(0);
        expect(error.message).toContain(HIDDEN_TOKEN);
        expect(error.message).not.toContain(token);
        expect(error.hint).toContain('--verbose');
    });

    it('says when a program is missing', async () => {
        const failure = runProgram({ program: 'docker', args: ['version'], env: { PATH: '/nonexistent' } });
        await expect(failure).rejects.toBeInstanceOf(ProgramMissingError);
    });
});
