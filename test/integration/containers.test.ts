import { appendFileSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as git from '../../src/integrations/git/index.js';
import { BASE_IMAGE, PEN_USER } from '../../src/modules/base-image/index.js';
import type { Config } from '../../src/modules/config/index.js';
import { cloneFolder, findPenRecord, penPaths, type PenRecord } from '../../src/modules/pen-records/index.js';
import { runInPen } from '../../src/modules/run-in-pen/index.js';
import { readSecrets } from '../../src/modules/secrets/index.js';
import {
    StartPenContainerStep,
    startPenContainer,
    type StartedContainer,
} from '../../src/modules/start-pen-container/index.js';
import {
    PLAYGROUND_WORKSPACE,
    clonePlayground,
    inspectContainer,
    listContainerIds,
    makeDotfiles,
    runDocker,
    useTestPens,
} from './helpers/index.js';

const pens = useTestPens();

function start({ record, config }: { record: PenRecord; config: Config }): Promise<StartedContainer> {
    const steps: StartPenContainerStep[] = [];
    return startPenContainer({ record, config, secrets: readSecrets(), onProgress: ({ step }) => steps.push(step) });
}

async function runScript({ started, script }: { started: StartedContainer; script: string }): Promise<string> {
    const output = await runInPen({ target: started, command: ['sh', '-c', script] });
    return output.stdout.trim();
}

function tokenValues(): string[] {
    return Object.values(readSecrets());
}

describe('a pen with dotfiles', () => {
    const name = pens.nameFor('start');
    let record: PenRecord;
    let started: StartedContainer;
    let dotfiles: string;

    it('starts from the base image, with the dotfiles installed and marks the pen as set up', async () => {
        dotfiles = makeDotfiles();
        record = await clonePlayground({ name, branch: 'simple' });
        started = await start({ record, config: { dotfiles: { path: dotfiles } } });
        expect(started.workspaceFolder).toBe(PLAYGROUND_WORKSPACE);
        expect(await runScript({ started, script: 'cat ~/.dotfiles-installs' })).toBe('installed');
        expect(inspectContainer(started.containerId).Config.Image).toBe(BASE_IMAGE);
        expect(findPenRecord(name)?.isSetUp).toBe(true);
    }, 600_000);

    it('labels the container, and leaves it unprivileged', () => {
        expect(listContainerIds(name)).toEqual([started.containerId]);
        const inspection = inspectContainer(started.containerId);
        expect(inspection.HostConfig.Privileged).toBe(false);
    });

    it('mounts the clone, the Claude folder and the tools', () => {
        const mounts = Object.fromEntries(
            inspectContainer(started.containerId).Mounts.map((mount) => [
                mount.Destination,
                mount.Name ?? mount.Source,
            ]),
        );
        expect(mounts[`${PEN_USER.home}/.claude`]).toBe(penPaths(name).claudeFolder);
        expect(mounts['/opt/pen']).toBe('pen-tools-stub');
        expect(mounts[PLAYGROUND_WORKSPACE]).toBe(cloneFolder(record));
        expect(Object.values(mounts)).not.toContain(dotfiles);
    });

    it('has its own copy of the dotfiles', async () => {
        await runScript({ started, script: 'echo changed >> ~/dotfiles/install.sh' });
        expect(readFileSync(join(dotfiles, 'install.sh'), 'utf8')).not.toContain('changed');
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

    it('keeps the output in the start log, with tokens hidden', () => {
        const log = readFileSync(penPaths(name).startLogFile, 'utf8');
        expect(log).toContain('docker run');
        expect(log).toContain('dotfiles installed');
        for (const token of tokenValues()) expect(log.includes(token)).toBe(false);
    });

    it('starts a stopped container again without needing the dotfiles', async () => {
        rmSync(dotfiles, { recursive: true });
        runDocker('stop', '-t', '1', started.containerId);
        const again = await start({ record: findPenRecord(name) ?? record, config: { dotfiles: { path: dotfiles } } });
        expect(again.containerId).toBe(started.containerId);
        expect(await runScript({ started: again, script: 'cat ~/.dotfiles-installs' })).toBe('installed');
    }, 300_000);
});

describe('a pen without dotfiles', () => {
    it('gets your git name and email', async () => {
        const record = await clonePlayground({ name: pens.nameFor('plain'), branch: 'main' });
        const started = await start({ record, config: {} });
        const identity = await git.findHostIdentity();
        expect(await runScript({ started, script: 'git config user.name || echo none' })).toBe(
            identity?.name ?? 'none',
        );
    }, 600_000);
});
