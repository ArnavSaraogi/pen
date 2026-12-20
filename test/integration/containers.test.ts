import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as devcontainer from '../../src/integrations/devcontainer/index.js';
import * as git from '../../src/integrations/git/index.js';
import type { Config } from '../../src/modules/config/index.js';
import { PenLabel, listPenContainers } from '../../src/modules/pen-docker-objects/index.js';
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
    const output = await runInPen({
        pen: started.record,
        environment: started.environment,
        command: ['sh', '-c', script],
    });
    return output.stdout.trim();
}

function tokenValues(): string[] {
    return Object.values(secrets);
}

describe('an image-based pen (the simple branch)', () => {
    const name = `test-simple-${suffix}`;
    let record: PenRecord;
    let started: StartedContainer;
    let dotfiles: string;

    it('builds and starts the container, with the dotfiles installed and the image recorded', async () => {
        dotfiles = makeDotfiles();
        record = await preparePen({ name, branch: 'simple' });
        started = await start({ record, config: { dotfiles: { path: dotfiles } } });
        expect(started).toMatchObject({
            user: 'node',
            home: '/home/node',
            workspaceFolder: '/workspaces/pen-playground',
        });
        expect(await runScript({ started, script: 'cat ~/.dotfiles-installs' })).toBe('installed');
        expect(findPenRecord(name)?.image).toBe(`pen-${name}`);
    }, 600_000);

    it('labels the container and every image it uses, and leaves no unlabelled build tag', () => {
        const [container] = listLabelled(name).containers;
        expect(listLabelled(name).containers).toHaveLength(1);
        const inspection = inspectContainer(container ?? '');
        expect(inspection.Config.Labels[PenLabel.Main]).toBe('true');
        expect(listLabelled(name).images).toContain(inspection.Image.replace('sha256:', '').slice(0, 12));
        expect(() => {
            execFileSync('docker', ['image', 'inspect', devcontainer.determineCliImageName(cloneFolder(record))], {
                stdio: 'ignore',
            });
        }).toThrow();
    });

    it('mounts the clone, the Claude folder, the dotfiles and the tools', () => {
        const mounts = Object.fromEntries(
            inspectContainer(started.containerId).Mounts.map((mount) => [
                mount.Destination,
                mount.Name ?? mount.Source,
            ]),
        );
        expect(mounts['/home/node/.claude']).toBe(penPaths(name).claudeFolder);
        expect(mounts['/home/node/dotfiles']).toBe(dotfiles);
        expect(mounts['/opt/pen']).toBe('pen-tools-stub');
        expect(mounts['/workspaces/pen-playground']).toBe(cloneFolder(record));
    });

    it("runs commands as the user, in the clone, with the tools on PATH and the repo's tests passing", async () => {
        expect(await runScript({ started, script: 'id -un && pwd && command -v gh && command -v claude' })).toBe(
            'node\n/workspaces/pen-playground\n/opt/pen/bin/gh\n/opt/pen/bin/claude',
        );
        expect(await runScript({ started, script: 'npm test 2>&1 | grep "^# pass"' })).toBe('# pass 1');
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
    });

    it("leaves git's name and email to the dotfiles", async () => {
        expect(await runScript({ started, script: 'git config user.name || echo none' })).toBe('none');
    });

    it('keeps the build output in the build log, with tokens hidden', () => {
        const log = readFileSync(penPaths(name).buildLogFile, 'utf8');
        expect(log).toContain('devcontainer up');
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

describe('a Compose pen (the main branch)', () => {
    const first = `test-compose-${suffix}`;
    const second = `test-compose2-${suffix}`;
    const starts: StartedContainer[] = [];

    it('builds and starts both pens, each with its own database, and the tests pass', async () => {
        for (const name of [first, second]) {
            starts.push(await start({ record: await preparePen({ name, branch: 'main' }), config: {} }));
        }
        const [one] = starts;
        if (one === undefined) throw new Error('no pen started');
        expect(one).toMatchObject({ user: 'node', workspaceFolder: '/workspaces/pen-playground' });
        expect(await runScript({ started: one, script: 'npm test 2>&1 | grep -E "^# (pass|fail)"' })).toBe(
            '# pass 4\n# fail 0',
        );
    }, 900_000);

    it('labels every container, volume, network and built image of the project', async () => {
        const objects = listLabelled(first);
        expect(objects.containers).toHaveLength(2);
        expect(objects.volumes).toHaveLength(1);
        expect(objects.networks).toHaveLength(1);
        expect(objects.images.length).toBeGreaterThanOrEqual(1);
        const containers = await listPenContainers(first);
        expect(containers.map((container) => container.isMain)).toEqual([true, false]);
        for (const container of containers) {
            const labels = inspectContainer(container.id).Config.Labels;
            expect(labels[PenLabel.Name]).toBe(first);
            expect(labels['com.docker.compose.project']).toBe(`pen-${first}`);
        }
        const clone = cloneFolder({ name: first, repo: PLAYGROUND });
        expect(() => {
            execFileSync('docker', ['image', 'inspect', devcontainer.determineCliImageName(clone)], {
                stdio: 'ignore',
            });
        }).toThrow();
    });

    it('mounts the Claude folder and the tools into the app container', () => {
        const mounts = inspectContainer(starts[0]?.containerId ?? '').Mounts.map(
            (mount) => `${mount.Name ?? mount.Source} -> ${mount.Destination}`,
        );
        expect(mounts).toContain(`${penPaths(first).claudeFolder} -> /home/node/.claude`);
        expect(mounts).toContain('pen-tools-stub -> /opt/pen');
    });

    it('passes your git name and email when there are no dotfiles', async () => {
        const identity = await git.findHostIdentity();
        const [one] = starts;
        if (one === undefined) throw new Error('no pen started');
        expect(await runScript({ started: one, script: 'git config user.name || echo none' })).toBe(
            identity?.name ?? 'none',
        );
    });

    it("keeps each pen's services separate", async () => {
        const query = (sql: string): string =>
            `SQL=${JSON.stringify(sql)} node -e 'const pg=require("pg");const c=new pg.Client({connectionString:process.env.DATABASE_URL});c.connect().then(()=>c.query(process.env.SQL)).then(r=>{console.log(JSON.stringify(r.rows));return c.end()})'`;
        const [one, two] = starts;
        if (one === undefined || two === undefined) throw new Error('both pens should have started');
        await runScript({ started: one, script: query('create table if not exists only_in_first (x int)') });
        expect(await runScript({ started: one, script: query("select to_regclass('only_in_first') as t") })).toBe(
            '[{"t":"only_in_first"}]',
        );
        expect(await runScript({ started: two, script: query("select to_regclass('only_in_first') as t") })).toBe(
            '[{"t":null}]',
        );
    });
});
