import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenError } from '../platform/errors/index.js';
import { logFile } from '../platform/paths/index.js';
import { Verbosity, isVerbose, setVerbosity } from '../platform/verbosity/index.js';
import { HIDDEN_TOKEN } from '../platform/hide-tokens/index.js';
import { main, runPen } from './main.js';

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
    const commands = [
        {
            name: 'test-fail',
            usage: 'test-fail',
            summary: 'fails on purpose',
            positionals: { min: 0, max: 0 },
            run: () =>
                Promise.reject(new PenError({ message: `the token ${token} was refused.`, hint: 'Run `pen setup`.' })),
        },
        {
            name: 'test-verbose',
            usage: 'test-verbose',
            summary: 'reports --verbose',
            positionals: { min: 0, max: 0 },
            run: () => Promise.resolve(isVerbose() ? 0 : 1),
        },
    ];

    afterEach(() => {
        setVerbosity(Verbosity.Quiet);
    });

    it('prints what went wrong and what to do next, and records it in pen.log, without tokens', async () => {
        expect(await runPen({ argv: ['test-fail'], commands })).toBe(1);
        expect(stderr).toBe(`pen: the token ${HIDDEN_TOKEN} was refused.\nRun \`pen setup\`.\n`);
        const log = readFileSync(logFile(), 'utf8');
        expect(log).toContain(`pen test-fail: error: the token ${HIDDEN_TOKEN} was refused.`);
        expect(log).not.toContain(token);
    });

    it("refuses the wrong number of arguments, with the usage, and doesn't record it in pen.log", async () => {
        const before = existsSync(logFile()) ? readFileSync(logFile(), 'utf8') : '';
        expect(await runPen({ argv: ['test-fail', 'extra'], commands })).toBe(2);
        expect(stderr).toContain('wrong number of arguments');
        expect(stderr).toContain('Usage: pen test-fail');
        expect(existsSync(logFile()) ? readFileSync(logFile(), 'utf8') : '').toBe(before);
    });

    it('takes --verbose before or after the command', async () => {
        expect(await runPen({ argv: ['--verbose', 'test-verbose'], commands })).toBe(0);
        setVerbosity(Verbosity.Quiet);
        expect(await runPen({ argv: ['test-verbose', '--verbose'], commands })).toBe(0);
        setVerbosity(Verbosity.Quiet);
        expect(await runPen({ argv: ['test-verbose'], commands })).toBe(1);
    });
});
