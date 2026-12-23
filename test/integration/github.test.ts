import { beforeAll, describe, expect, it } from 'vitest';
import * as github from '../../src/integrations/github/index.js';
import { readGitHubToken } from '../../src/modules/secrets/index.js';
import { PLAYGROUND_REPO_NAME, useRealSecrets } from './helpers/index.js';

let token: string;
beforeAll(() => {
    token = readGitHubToken(useRealSecrets());
});

describe('GitHub lookups on the playground repo', () => {
    it("takes a bare name as a repo in the token's account", async () => {
        const { login } = await github.readTokenAccount(token);
        expect((await github.readRepository({ token, repo: PLAYGROUND_REPO_NAME })).fullName).toBe(
            `${login}/${PLAYGROUND_REPO_NAME}`,
        );
    });
});
