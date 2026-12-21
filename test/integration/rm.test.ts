import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findMainContainer } from '../../src/modules/pen-docker-objects/index.js';
import { cloneFolder, findPenRecord, penPaths } from '../../src/modules/pen-records/index.js';
import { logFile } from '../../src/platform/paths/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_WORKSPACE,
    deleteLabelled,
    listLabelled,
    useRealSecrets,
    useStubTools,
    waitUntilClaudeStops,
} from './helpers.js';
import { PEN, openTerminal, type Terminal } from './terminal.js';

const suffix = Math.random().toString(36).slice(2, 7);
const made: string[] = [];
const terminals: Terminal[] = [];

beforeAll(async () => {
    useRealSecrets();
    await useStubTools();
});
afterAll(() => {
    for (const terminal of terminals) terminal.close();
    for (const name of made) deleteLabelled(name);
});

function runPen(...args: string[]): SpawnSyncReturns<string> {
    return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

async function createPen({ name, fromBranch }: { name: string; fromBranch?: string }): Promise<Terminal> {
    made.push(name);
    const from = fromBranch === undefined ? [] : ['--from', fromBranch];
    const terminal = openTerminal({ session: `pen-test-${name}`, penArgs: ['new', PLAYGROUND, name, ...from] });
    terminals.push(terminal);
    await terminal.waitFor('stub claude is open');
    return terminal;
}

function runGit({ name, args }: { name: string; args: string[] }): string {
    return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd: cloneFolder({ name, repo: PLAYGROUND }),
        encoding: 'utf8',
    });
}

const NOTHING = { containers: [], images: [], volumes: [], networks: [] };

describe('pen rm', () => {
    const name = `test-rm-${suffix}`;
    const clone = cloneFolder({ name, repo: PLAYGROUND });
    let claude: Terminal;

    it("won't remove a pen while Claude is working in it", async () => {
        claude = await createPen({ name, fromBranch: 'simple' });
        const result = runPen('rm', name);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`Claude is working in ${name}.`);
        expect(result.stderr).toContain('add --force');
        expect(existsSync(clone)).toBe(true);
    }, 600_000);

    it("won't remove a pen with work that isn't on GitHub", async () => {
        claude.close();
        await waitUntilClaudeStops(name);
        runGit({ name, args: ['switch', '--quiet', '--create', 'test-rm-branch'] });
        writeFileSync(join(clone, 'notes.txt'), 'x\n');
        runGit({ name, args: ['add', 'notes.txt'] });
        runGit({ name, args: ['commit', '--quiet', '-m', 'not pushed'] });
        writeFileSync(join(clone, 'scratch.txt'), 'y\n');

        const result = runPen('rm', name);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
            `${name} has work that isn't on GitHub: 1 changed file, and commits that aren't on GitHub on test-rm-branch (1 commit).`,
        );
        expect(result.stderr).toContain(`pen shell ${name}`);
    });

    it('with --force, removes everything but the record and the chats, even files made as root', async () => {
        // A folder made as root inside the container can't be deleted from the machine.
        const container = await findMainContainer(name);
        execFileSync('docker', [
            'exec',
            '-u',
            'root',
            container?.id ?? '',
            'sh',
            '-c',
            `mkdir -p ${PLAYGROUND_WORKSPACE}/root-only && touch ${PLAYGROUND_WORKSPACE}/root-only/file`,
        ]);

        const result = runPen('rm', name, '--force');
        expect(result.status).toBe(0);
        expect(result.stdout).toContain(`removed ${name}. Its chats are kept: \`pen resume ${name}\` brings it back`);

        const paths = penPaths(name);
        expect(findPenRecord(name)?.removedBranch).toBe('test-rm-branch');
        expect(existsSync(paths.cloneParentFolder)).toBe(false);
        expect(existsSync(paths.generatedConfigFolder)).toBe(false);
        expect(existsSync(join(paths.claudeFolder, 'stub-calls.jsonl'))).toBe(true);
        expect(existsSync(paths.buildLogFile)).toBe(true);
        expect(listLabelled(name)).toEqual(NOTHING);
        expect(readFileSync(logFile(), 'utf8')).toMatch(
            new RegExp(
                `removed pen ${name} \\(on test-rm-branch\\) \\(with --force: deleted 2 changed files, and commits`,
            ),
        );
        expect(runPen('ls', '--all').stdout).toMatch(new RegExp(`${name}\\s+${PLAYGROUND}\\s+removed`));
    }, 120_000);

    it('says so when the pen is already removed', () => {
        const result = runPen('rm', name);
        expect(result.status).toBe(0);
        expect(result.stdout).toBe(
            `${name} is already removed. Its chats are kept; \`pen rm ${name} --purge\` deletes them.\n`,
        );
    });

    it('with --purge, deletes the chats and the build log too', () => {
        const result = runPen('rm', name, '--purge');
        expect(result.status).toBe(0);
        expect(result.stdout).toBe(`purged ${name}\n`);
        expect(existsSync(penPaths(name).penFolder)).toBe(false);
        expect(existsSync(penPaths(name).buildLogFile)).toBe(false);
        expect(readFileSync(logFile(), 'utf8')).toContain(`purged pen ${name}`);

        const again = runPen('rm', name);
        expect(again.status).toBe(1);
        expect(again.stderr).toContain('pen ls --all');
    });
});

describe('pen rm with Compose', () => {
    it("deletes the services' containers, volumes and network too", async () => {
        const name = `test-rmc-${suffix}`;
        const claude = await createPen({ name });
        const before = listLabelled(name);
        expect(before.containers.length).toBe(2);
        expect(before.volumes.length).toBeGreaterThanOrEqual(1);
        expect(before.networks.length).toBeGreaterThanOrEqual(1);
        claude.close();
        await waitUntilClaudeStops(name);

        const result = runPen('rm', name);
        expect(result.stderr).toBe('');
        expect(result.status).toBe(0);
        expect(listLabelled(name)).toEqual(NOTHING);
    }, 600_000);
});
