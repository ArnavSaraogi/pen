import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InstallClaudeStep } from '../../modules/install-claude/index.js';
import { printProgress } from './progress-messages.js';

let stderr = '';
beforeEach(() => {
    stderr = '';
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        stderr += String(chunk);
        return true;
    });
});
afterEach(() => {
    vi.restoreAllMocks();
});

describe('progress lines', () => {
    it('name the version of Claude Code being installed', () => {
        printProgress({ step: InstallClaudeStep.Installing, version: '2.1.0' });
        expect(stderr).toBe('installing Claude Code 2.1.0 for pens...\n');
    });

    it('say why the daily update failed', () => {
        printProgress({ step: InstallClaudeStep.UpdateFailed, problem: "couldn't reach npm" });
        expect(stderr).toBe("pen: couldn't update Claude Code: couldn't reach npm\n");
    });
});
