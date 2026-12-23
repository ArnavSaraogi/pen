import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenError } from '../../platform/errors/index.js';
import { findInstalledClaudeVersion, installFolder, updateClaudeOnceADay } from './install-claude.js';
import { InstallClaudeStep, type InstallClaudeProgress } from './types.js';

beforeEach(() => {
    rmSync(installFolder(), { recursive: true, force: true });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe('the daily Claude Code update while offline', () => {
    it('keeps the installed version, and says the update failed', async () => {
        for (const folder of ['versions', 'bin']) mkdirSync(join(installFolder(), folder), { recursive: true });
        writeFileSync(join(installFolder(), 'versions', '2.1.0'), '');
        symlinkSync('../versions/2.1.0', join(installFolder(), 'bin', 'claude'));
        const steps: InstallClaudeProgress['step'][] = [];
        await updateClaudeOnceADay({ onProgress: ({ step }) => steps.push(step) });
        expect(steps).toEqual([InstallClaudeStep.UpdateFailed]);
        expect(findInstalledClaudeVersion()).toBe('2.1.0');
    });

    it('stops the command when nothing is installed yet', async () => {
        await expect(updateClaudeOnceADay({ onProgress: () => undefined })).rejects.toThrow(PenError);
    });
});
