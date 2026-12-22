import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolsVolumeStep, Tool } from '../../modules/tools-volume/index.js';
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
    it('name the tools being installed', () => {
        printProgress({
            step: ToolsVolumeStep.Installing,
            tools: [
                { tool: Tool.ClaudeCode, version: '2.1.0' },
                { tool: Tool.Gh, version: '2.80.0' },
            ],
        });
        expect(stderr).toBe('installing Claude Code 2.1.0 and gh 2.80.0 for pens...\n');
    });

    it('name the tools when the daily update fails', () => {
        printProgress({ step: ToolsVolumeStep.UpdateFailed, problem: "couldn't reach GitHub" });
        expect(stderr).toBe("pen: couldn't update Claude Code and gh: couldn't reach GitHub\n");
    });
});
