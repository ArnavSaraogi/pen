import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as git from '../../src/integrations/git/index.js';
import { ConfigKind, readRepoConfig, writeGeneratedConfig } from '../../src/modules/generated-config/index.js';
import { cloneFolder, createPenRecord } from '../../src/modules/pen-records/index.js';
import { readGitHubToken } from '../../src/modules/secrets/index.js';
import { PLAYGROUND, useRealSecrets } from './helpers.js';

let token: string;
beforeAll(() => {
    token = readGitHubToken(useRealSecrets());
});

async function preparePen({ name, branch }: { name: string; branch: string }): Promise<string> {
    const record = createPenRecord({ name, repo: PLAYGROUND, startBranch: branch });
    await git.cloneRepository({ token, repo: PLAYGROUND, branch, folder: cloneFolder(record) });
    return cloneFolder(record);
}

describe("the generated config for the playground repo's branches", () => {
    it("points the simple branch's image config at pen's image", async () => {
        const clone = await preparePen({ name: 'config-simple', branch: 'simple' });
        const repoConfig = await readRepoConfig({ name: 'config-simple', cloneFolder: clone });
        expect(repoConfig.kind).toBe(ConfigKind.Image);
        const generated = JSON.parse(
            readFileSync(await writeGeneratedConfig({ name: 'config-simple', repoConfig }), 'utf8'),
        ) as Record<string, unknown>;
        expect(generated.image).toBe('pen-config-simple');
        expect(generated.features).toBeUndefined();
    }, 120_000);

    it("labels every part of main's Compose project, and points its app service at pen's image", async () => {
        const clone = await preparePen({ name: 'config-compose', branch: 'main' });
        const repoConfig = await readRepoConfig({ name: 'config-compose', cloneFolder: clone });
        expect(repoConfig.kind).toBe(ConfigKind.Compose);
        const file = await writeGeneratedConfig({ name: 'config-compose', repoConfig });
        const generated = JSON.parse(readFileSync(file, 'utf8')) as { dockerComposeFile: string[]; service: string };
        const composeFile = generated.dockerComposeFile.at(-1) ?? '';
        expect(composeFile.endsWith('/builds/config-compose/compose.yml')).toBe(true);
        const compose = readFileSync(composeFile, 'utf8');
        expect(compose).toContain(`  "${generated.service}":\n    image: "pen-config-compose"\n    build: !reset null`);
        const labelled = compose.split('\n').filter((line) => line.trim() === 'pen.name: "config-compose"').length;
        const named = compose.split('\n').filter((line) => /^ {2}"[^"]+":$/.test(line)).length;
        expect(labelled).toBeGreaterThanOrEqual(named);
    }, 120_000);
});
