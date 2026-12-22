import { mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASE_IMAGE, PEN_USER } from '../../src/modules/base-image/index.js';
import {
    CLAUDE_UPDATE_JOB,
    claudeMount,
    findInstalledClaudeVersion,
    installFolder,
    updateClaude,
    updateClaudeOnceADay,
    type InstallClaudeProgress,
} from '../../src/modules/install-claude/index.js';
import * as docker from '../../src/integrations/docker/index.js';
import { isDailyJobDue } from '../../src/platform/daily-jobs/index.js';

function runInHelper(script: string): Promise<string> {
    return docker.runHelperContainer({
        image: BASE_IMAGE,
        user: PEN_USER.name,
        labels: {},
        mounts: [claudeMount()],
        script,
    });
}

function addFakeVersion(version: string): void {
    mkdirSync(join(installFolder(), 'versions'), { recursive: true });
    writeFileSync(join(installFolder(), 'versions', version), '');
}

describe('installing Claude Code', () => {
    const steps: InstallClaudeProgress[] = [];
    const onProgress = (progress: InstallClaudeProgress): void => {
        steps.push(progress);
    };

    it('installs the newest version, and keeps the one before', async () => {
        expect(findInstalledClaudeVersion()).toBeUndefined();
        for (const version of ['0.0.1', '0.0.2']) addFakeVersion(version);
        mkdirSync(join(installFolder(), 'bin'));
        symlinkSync('../versions/0.0.2', join(installFolder(), 'bin', 'claude'));
        expect(findInstalledClaudeVersion()).toBe('0.0.2');

        const { from, to } = await updateClaude({ onProgress });
        expect(from).toBe('0.0.2');
        expect(to).toMatch(/^\d+\.\d+\.\d+$/);
        expect(findInstalledClaudeVersion()).toBe(to);
        expect(readdirSync(join(installFolder(), 'versions')).sort()).toEqual(['0.0.2', to].sort());
        expect(steps).toHaveLength(1);
        expect(isDailyJobDue(CLAUDE_UPDATE_JOB)).toBe(false);
    }, 300_000);

    it('gives pens a program they can run, in a folder they can only read', async () => {
        const version = findInstalledClaudeVersion() ?? '';
        expect(await runInHelper('/opt/pen/bin/claude --version')).toContain(`${version} (Claude Code)`);
        expect(await runInHelper('touch /opt/pen/file 2>&1 || true')).toContain('Read-only file system');
    }, 60_000);

    it('installs nothing when it already has the newest version', async () => {
        steps.length = 0;
        const { from, to } = await updateClaude({ onProgress });
        expect(from).toBe(to);
        await updateClaudeOnceADay({ onProgress });
        expect(steps).toEqual([]);
    }, 60_000);
});
