import { describe, expect, it } from 'vitest';
import * as docker from '../../src/integrations/docker/index.js';
import { findPenContainer } from '../../src/modules/pen-containers/index.js';
import { PLAYGROUND_PROMPT, isClaudeRunningInPen, runPen, type Terminal, useTestPens } from './helpers/index.js';

const pens = useTestPens();
const name = pens.nameFor('stop');

async function readState(): Promise<docker.ContainerState | undefined> {
    return (await findPenContainer(name))?.state;
}

describe('pen stop', () => {
    let claude: Terminal;

    it("won't stop a pen while Claude is working in it", async () => {
        claude = await pens.createPen(name);
        for (const args of [[name], ['--all']]) {
            const result = runPen('stop', ...args);
            expect(result.status).toBe(1);
            expect(result.stderr).toContain(`Claude is working in ${name}`);
        }
        expect(await readState()).toBe(docker.ContainerState.Running);
        expect(await isClaudeRunningInPen(name)).toBe(true);
    }, 600_000);

    it('with --force has the helper stop Claude, then stops the container', async () => {
        const result = runPen('stop', name, '--force');
        expect(result.status).toBe(0);
        expect(await claude.waitFor('PEN_EXIT=')).toContain('PEN_EXIT=0');
        expect(await readState()).toBe(docker.ContainerState.Exited);

        expect(runPen('stop', name).status).toBe(0);
        expect(runPen('stop', '--all').status).toBe(0);
    }, 60_000);

    it('with --all stops every running pen', async () => {
        const shell = pens.openPen('shell', name);
        await shell.waitFor(PLAYGROUND_PROMPT);
        shell.typeLine('exit');
        await shell.waitFor('PEN_EXIT=0');
        const result = runPen('stop', '--all');
        expect(result.status).toBe(0);
        expect(await readState()).toBe(docker.ContainerState.Exited);
    }, 180_000);

    it('asks for a name or --all, not both or neither', () => {
        for (const args of [[], [name, '--all']]) {
            expect(runPen('stop', ...args).status).toBe(2);
        }
    });
});
