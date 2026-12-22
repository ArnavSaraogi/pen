import { execFileSync } from 'node:child_process';
import * as git from '../../../src/integrations/git/index.js';
import { cloneFolder, createPenRecord, type PenRecord } from '../../../src/modules/pen-records/index.js';
import { readGitHubToken, readSecrets } from '../../../src/modules/secrets/index.js';

function readPlayground(): string {
    const repo = process.env.PEN_PLAYGROUND;
    if (repo === undefined || repo === '') {
        throw new Error(
            'integration tests need PEN_PLAYGROUND=owner/repo: a GitHub repo your token can reach, with a `main` branch, and a `simple` branch where `npm test` passes.',
        );
    }
    return repo;
}

export const PLAYGROUND = readPlayground();
export const PLAYGROUND_REPO_NAME = PLAYGROUND.split('/').at(-1) ?? '';
export const PLAYGROUND_WORKSPACE = `/workspaces/${PLAYGROUND_REPO_NAME}`;
export const PLAYGROUND_PROMPT = new RegExp(`${PLAYGROUND_REPO_NAME.replaceAll('.', '\\.')}.*\\$\\s*$`, 'm');

/** With GitHub access: a blobless clone fetches files on checkout. */
export function runGitInClone({ name, args }: { name: string; args: readonly string[] }): string {
    return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd: cloneFolder({ name, repo: PLAYGROUND }),
        encoding: 'utf8',
        env: { ...process.env, ...git.credentialEnvironment({ token: readGitHubToken(readSecrets()) }) },
    }).trim();
}

/** A pen's record and clone, with no container yet. */
export async function clonePlayground({ name, branch }: { name: string; branch: string }): Promise<PenRecord> {
    const record = createPenRecord({ name, repo: PLAYGROUND, startBranch: branch });
    const token = readGitHubToken(readSecrets());
    await git.cloneRepository({ token, repo: PLAYGROUND, branch, folder: cloneFolder(record) });
    return record;
}
