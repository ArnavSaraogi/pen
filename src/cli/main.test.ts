import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from './main.js';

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
