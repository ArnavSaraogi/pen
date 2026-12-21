import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as devcontainer from '../../src/integrations/devcontainer/index.js';
import * as git from '../../src/integrations/git/index.js';
import { readGitHubToken } from '../../src/modules/secrets/index.js';
import { PLAYGROUND, PLAYGROUND_REPO_NAME, useRealSecrets } from './helpers.js';

let token: string;
beforeAll(() => {
    token = readGitHubToken(useRealSecrets());
});

async function cloneBranch(branch: string): Promise<string> {
    const folder = join(mkdtempSync(join(tmpdir(), 'pen-devcontainer-')), PLAYGROUND_REPO_NAME);
    await git.cloneRepository({ token, repo: PLAYGROUND, branch, folder });
    return folder;
}

describe("reading the playground repo's devcontainer configs", () => {
    it('reads the image config on the simple branch', async () => {
        const folder = await cloneBranch('simple');
        const { configuration, configFile } = await devcontainer.readRepoConfiguration({
            workspaceFolder: folder,
            composeProjectName: 'pen-test-read',
        });
        expect(configFile).toBe(join(folder, '.devcontainer', 'devcontainer.json'));
        expect(typeof configuration.image).toBe('string');
        expect(configuration.dockerComposeFile).toBeUndefined();
    }, 120_000);

    it('reads the Compose config on main', async () => {
        const folder = await cloneBranch('main');
        const { configuration } = await devcontainer.readRepoConfiguration({
            workspaceFolder: folder,
            composeProjectName: 'pen-test-read',
        });
        expect(configuration.dockerComposeFile).toBeDefined();
        expect(typeof configuration.service).toBe('string');
    }, 120_000);

    it('says where the config should be when there is none', async () => {
        const folder = mkdtempSync(join(tmpdir(), 'pen-no-config-'));
        await expect(
            devcontainer.readRepoConfiguration({ workspaceFolder: folder, composeProjectName: 'pen-test-read' }),
        ).rejects.toThrow("couldn't read the repo's devcontainer config");
    }, 120_000);
});
