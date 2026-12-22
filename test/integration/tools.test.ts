import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE_IMAGE, PEN_USER } from '../../src/modules/base-image/index.js';
import {
    HELPER_VERSION,
    TOOLS_UPDATE_JOB,
    TOOLS_FOLDER,
    TOOLS_LABEL,
    Tool,
    installMissingTools,
    readToolVersions,
    updateTools,
} from '../../src/modules/tools-volume/index.js';
import { findGitHubToken } from '../../src/modules/secrets/index.js';
import { isDailyJobDue } from '../../src/platform/daily-jobs/index.js';
import { useRealSecrets } from './helpers/index.js';

const volume = `pen-tools-test-${randomBytes(4).toString('hex')}`;
const foreign = `${volume}-foreign`;

const onProgress = (): void => undefined;

let githubToken: string | undefined;
beforeAll(() => {
    process.env.PEN_TOOLS_VOLUME = volume;
    githubToken = findGitHubToken(useRealSecrets());
});
afterAll(() => {
    execFileSync('docker', ['volume', 'rm', '-f', volume], { stdio: 'ignore' });
    execFileSync('docker', ['volume', 'rm', '-f', foreign], { stdio: 'ignore' });
});

function runInPen(command: string): string {
    return execFileSync(
        'docker',
        [
            'run',
            '--rm',
            '-u',
            PEN_USER.name,
            '--label',
            `${TOOLS_LABEL}=true`,
            '--mount',
            `type=volume,source=${volume},target=${TOOLS_FOLDER}`,
            BASE_IMAGE,
            'sh',
            '-c',
            command,
        ],
        { encoding: 'utf8' },
    );
}

describe('the tools volume', () => {
    it('installs Claude Code, gh and the helper, which run in a pen as a non-root user', async () => {
        expect(await readToolVersions()).toBeUndefined();
        const installing: unknown[] = [];
        const updates = await updateTools({ githubToken, onProgress: (progress) => installing.push(progress) });
        expect(updates.map((update) => [update.tool, update.from])).toEqual([
            [Tool.ClaudeCode, undefined],
            [Tool.Gh, undefined],
        ]);
        expect(installing).toHaveLength(1);
        const versions = await readToolVersions();
        expect(versions?.claudeCode).toMatch(/^\d+\.\d+\.\d+$/);
        expect(versions?.gh).toMatch(/^\d+\.\d+\.\d+$/);
        expect(versions?.helper).toBe(HELPER_VERSION);
        expect(isDailyJobDue(TOOLS_UPDATE_JOB)).toBe(false);

        const output = runInPen(
            '/opt/pen/bin/claude --version && /opt/pen/bin/gh --version && /opt/pen/bin/pen-helper version',
        );
        expect(output).toContain(`${versions?.claudeCode ?? ''} (Claude Code)`);
        expect(output).toContain(`gh version ${versions?.gh ?? ''}`);
        expect(output.trim().endsWith(String(HELPER_VERSION))).toBe(true);

        expect(runInPen('cd /opt/pen && find . -maxdepth 2 -not -name ".lock" | sort').trim().split('\n')).toEqual([
            '.',
            './bin',
            './bin/claude',
            './bin/gh',
            './bin/pen-helper',
            './claude',
            `./claude/${versions?.claudeCode ?? ''}`,
            './gh',
            `./gh/${versions?.gh ?? ''}`,
        ]);
    }, 600_000);

    it('installs nothing when everything is already the newest', async () => {
        const installing: unknown[] = [];
        const updates = await updateTools({ githubToken, onProgress: (progress) => installing.push(progress) });
        for (const update of updates) expect(update.from).toBe(update.to);
        expect(installing).toEqual([]);
        await installMissingTools({ githubToken, onProgress });
    }, 120_000);

    it("won't touch a volume by that name that pen didn't make", async () => {
        execFileSync('docker', ['volume', 'create', foreign], { stdio: 'ignore' });
        process.env.PEN_TOOLS_VOLUME = foreign;
        try {
            await expect(updateTools({ githubToken, onProgress })).rejects.toThrow("that pen didn't make");
        } finally {
            process.env.PEN_TOOLS_VOLUME = volume;
        }
    });
});
