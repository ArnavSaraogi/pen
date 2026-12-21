import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as git from '../../src/integrations/git/index.js';
import { readGitHubToken } from '../../src/modules/secrets/index.js';
import { PLAYGROUND, PLAYGROUND_REPO_NAME, useRealSecrets } from './helpers.js';

let token: string;
beforeAll(() => {
    token = readGitHubToken(useRealSecrets());
});

function filesIn(folder: string): string[] {
    return readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name));
}

describe('cloning the playground repo', () => {
    it('makes a blobless clone of the starting branch, with no token saved anywhere', async () => {
        const folder = join(mkdtempSync(join(tmpdir(), 'pen-clone-')), PLAYGROUND_REPO_NAME);
        await git.cloneRepository({ token, repo: PLAYGROUND, branch: 'simple', folder });

        const runGit = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim();
        expect(await git.findCurrentBranch(folder)).toBe('simple');
        expect(runGit('config', 'remote.origin.partialclonefilter')).toBe('blob:none');
        expect(runGit('config', 'remote.origin.url')).toBe(`https://github.com/${PLAYGROUND}.git`);
        expect(runGit('branch', '-r')).toContain('origin/main');
        expect(statSync(join(folder, '.devcontainer', 'devcontainer.json')).isFile()).toBe(true);

        for (const file of filesIn(join(folder, '.git'))) {
            expect(readFileSync(file).includes(token), `${file} holds the token`).toBe(false);
        }
    });

    it("says what went wrong when the branch doesn't exist", async () => {
        const folder = join(mkdtempSync(join(tmpdir(), 'pen-clone-')), PLAYGROUND_REPO_NAME);
        await expect(
            git.cloneRepository({ token, repo: PLAYGROUND, branch: 'no-such-branch', folder }),
        ).rejects.toThrow(`couldn't clone ${PLAYGROUND} (no-such-branch)`);
    });
});
