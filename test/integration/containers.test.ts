import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as git from '../../src/integrations/git/index.js';
import { BASE_IMAGE, PEN_USER } from '../../src/modules/base-image/index.js';
import type { Config } from '../../src/modules/config/index.js';
import { PenLabel } from '../../src/modules/pen-docker-objects/index.js';
import {
    cloneFolder,
    createPenRecord,
    findPenRecord,
    penPaths,
    type PenRecord,
} from '../../src/modules/pen-records/index.js';
import { runInPen } from '../../src/modules/run-in-pen/index.js';
import { readGitHubToken, type Secrets } from '../../src/modules/secrets/index.js';
import {
    StartPenContainerStep,
    startPenContainer,
    type StartedContainer,
} from '../../src/modules/start-pen-container/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_WORKSPACE,
    deleteLabelled,
    inspectContainer,
    listLabelled,
    makeDotfiles,
    useRealSecrets,
    useStubTools,
} from './helpers.js';

const suffix = Math.random().toString(36).slice(2, 7);
const made: string[] = [];

let secrets: Secrets;
beforeAll(async () => {
    secrets = useRealSecrets();
    await useStubTools();
});
afterAll(() => {
    for (const name of made) deleteLabelled(name);
});

async function preparePen({ name, branch }: { name: string; branch: string }): Promise<PenRecord> {
    made.push(name);
    const record = createPenRecord({ name, repo: PLAYGROUND, startBranch: branch });
    await git.cloneRepository({
        token: readGitHubToken(secrets),
        repo: PLAYGROUND,
        branch,
        folder: cloneFolder(record),
    });
    return record;
}

function start({ record, config }: { record: PenRecord; config: Config }): Promise<StartedContainer> {
    const steps: StartPenContainerStep[] = [];
    return startPenContainer({ record, config, secrets, onProgress: ({ step }) => steps.push(step) });
}

async function runScript({ started, script }: { started: StartedContainer; script: string }): Promise<string> {
    const output = await runInPen({ target: started, command: ['sh', '-c', script] });
    return output.stdout.trim();
}

function tokenValues(): string[] {
    return Object.values(secrets);
}

describe('a pen with dotfiles', () => {
    const name = `test-start-${suffix}`;
    let record: PenRecord;
    let started: StartedContainer;
    let dotfiles: string;

    it('starts from the base image, with the dotfiles installed and the image recorded', async () => {
        dotfiles = makeDotfiles();
        record = await preparePen({ name, branch: 'simple' });
        started = await start({ record, config: { dotfiles: { path: dotfiles } } });
        expect(started.workspaceFolder).toBe(PLAYGROUND_WORKSPACE);
        expect(await runScript({ started, script: 'cat ~/.dotfiles-installs' })).toBe('installed');
        expect(findPenRecord(name)?.image).toBe(BASE_IMAGE);
    }, 600_000);

    it('labels the container, and leaves it unprivileged', () => {
        const [container] = listLabelled(name).containers;
        expect(listLabelled(name).containers).toHaveLength(1);
        const inspection = inspectContainer(container ?? '');
        expect(inspection.Config.Labels[PenLabel.Main]).toBe('true');
        expect(inspection.HostConfig.Privileged).toBe(false);
    });

    it('mounts the clone, the Claude folder, the dotfiles and the tools', () => {
        const mounts = Object.fromEntries(
            inspectContainer(started.containerId).Mounts.map((mount) => [
                mount.Destination,
                mount.Name ?? mount.Source,
            ]),
        );
        expect(mounts[`${PEN_USER.home}/.claude`]).toBe(penPaths(name).claudeFolder);
        expect(mounts[`${PEN_USER.home}/dotfiles`]).toBe(dotfiles);
        expect(mounts['/opt/pen']).toBe('pen-tools-stub');
        expect(mounts[PLAYGROUND_WORKSPACE]).toBe(cloneFolder(record));
    });

    it("runs commands as the pen's user, in the clone, with the tools on PATH and the repo's tests passing", async () => {
        expect(
            await runScript({ started, script: 'id -un && id -u && pwd && command -v gh && command -v claude' }),
        ).toBe(`${PEN_USER.name}\n${PEN_USER.id}\n${PLAYGROUND_WORKSPACE}\n/opt/pen/bin/gh\n/opt/pen/bin/claude`);
        await runScript({ started, script: 'npm install && npm test' });
    }, 120_000);

    it('lets Claude install system packages, and edit files made on the machine and the other way round', async () => {
        expect(await runScript({ started, script: 'sudo -n id -u' })).toBe('0');
        const file = join(cloneFolder(record), 'shared.txt');
        writeFileSync(file, 'machine\n');
        await runScript({ started, script: 'echo pen >> shared.txt && echo pen > from-pen.txt' });
        appendFileSync(file, 'machine again\n');
        expect(readFileSync(file, 'utf8')).toBe('machine\npen\nmachine again\n');
        expect(statSync(join(cloneFolder(record), 'from-pen.txt')).uid).toBe(process.getuid?.());
    });

    it('gives commands the tokens and git credentials without saving them in the container', async () => {
        expect(await runScript({ started, script: 'echo ${GH_TOKEN:+set}' })).toBe('set');
        expect(await runScript({ started, script: 'git ls-remote origin refs/heads/simple | wc -l' })).toBe('1');

        const environment = inspectContainer(started.containerId).Config.Env.join('\n');
        for (const token of tokenValues()) expect(environment.includes(token)).toBe(false);
        const found = await runScript({
            started,
            script: 'for t in "$GH_TOKEN" "${CLAUDE_CODE_OAUTH_TOKEN:-}${ANTHROPIC_API_KEY:-}"; do grep -rlsF "$t" /home /workspaces /tmp /etc 2>/dev/null; done; true',
        });
        expect(found).toBe('');
    }, 300_000);

    it("leaves git's name and email to the dotfiles", async () => {
        expect(await runScript({ started, script: 'git config user.name || echo none' })).toBe('none');
    });

    it('keeps the output in the build log, with tokens hidden', () => {
        const log = readFileSync(penPaths(name).buildLogFile, 'utf8');
        expect(log).toContain('docker run');
        expect(log).toContain('dotfiles installed');
        for (const token of tokenValues()) expect(log.includes(token)).toBe(false);
    });

    it('starts a stopped container again without installing the dotfiles again', async () => {
        execFileSync('docker', ['stop', '-t', '1', started.containerId], { stdio: 'ignore' });
        const again = await start({ record: findPenRecord(name) ?? record, config: { dotfiles: { path: dotfiles } } });
        expect(again.containerId).toBe(started.containerId);
        expect(await runScript({ started: again, script: 'cat ~/.dotfiles-installs' })).toBe('installed');
    }, 300_000);
});

describe('a pen without dotfiles', () => {
    it('gets your git name and email', async () => {
        const record = await preparePen({ name: `test-plain-${suffix}`, branch: 'main' });
        const started = await start({ record, config: {} });
        const identity = await git.findHostIdentity();
        expect(await runScript({ started, script: 'git config user.name || echo none' })).toBe(
            identity?.name ?? 'none',
        );
    }, 600_000);
});
