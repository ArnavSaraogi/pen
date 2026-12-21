import { beforeAll, describe, expect, it } from 'vitest';
import * as github from '../../src/integrations/github/index.js';
import { readGitHubToken } from '../../src/modules/secrets/index.js';
import { PLAYGROUND, PLAYGROUND_REPO_NAME, useRealSecrets } from './helpers.js';

let token: string;
beforeAll(() => {
    token = readGitHubToken(useRealSecrets());
});

describe('GitHub lookups on the playground repo', () => {
    it('finds the repo by owner/repo, with its default branch', async () => {
        expect(await github.readRepository({ token, repo: PLAYGROUND })).toEqual({
            fullName: PLAYGROUND,
            defaultBranch: 'main',
        });
    });

    it("takes a bare name as a repo in the token's account", async () => {
        const { login } = await github.readTokenAccount(token);
        expect((await github.readRepository({ token, repo: PLAYGROUND_REPO_NAME })).fullName).toBe(
            `${login}/${PLAYGROUND_REPO_NAME}`,
        );
    });

    it("says when a repo can't be found or reached", async () => {
        await expect(github.readRepository({ token, repo: `${PLAYGROUND}-does-not-exist` })).rejects.toThrow(
            "can't find",
        );
        await expect(github.readRepository({ token, repo: 'a/b/c' })).rejects.toThrow("isn't a GitHub repo name");
    });

    it('checks branches', async () => {
        expect(await github.hasBranch({ token, repo: PLAYGROUND, branch: 'simple' })).toBe(true);
        expect(await github.hasBranch({ token, repo: PLAYGROUND, branch: 'no-such-branch' })).toBe(false);
    });

    it('finds the devcontainer config on each branch', async () => {
        const path = '.devcontainer/devcontainer.json';
        expect(await github.hasFile({ token, repo: PLAYGROUND, branch: 'main', path })).toBe(true);
        expect(await github.hasFile({ token, repo: PLAYGROUND, branch: 'simple', path })).toBe(true);
        expect(await github.hasFile({ token, repo: PLAYGROUND, branch: 'main', path: '.devcontainer.json' })).toBe(
            false,
        );
        expect(await github.hasFile({ token, repo: PLAYGROUND, branch: 'no-such-branch', path })).toBe(false);
    });
});
