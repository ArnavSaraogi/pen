import { describe, expect, it } from 'vitest';
import * as docker from '../../src/integrations/docker/index.js';
import { findPenContainer } from '../../src/modules/pen-containers/index.js';
import {
    clonePlayground,
    isClaudeRunningInPen,
    runPen,
    startPen,
    type Terminal,
    useTestPens,
} from './helpers/index.js';

const pens = useTestPens();
const name = pens.nameFor('stop');

async function readState(pen: string): Promise<docker.ContainerState | undefined> {
    return (await findPenContainer(pen))?.state;
}

describe('pen stop', () => {
    let claude: Terminal;

    it("won't stop a pen while Claude is working in it", async () => {
        claude = await pens.createPen(name);
        const result = runPen('stop', name);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`Claude is working in ${name}`);
        expect(await readState(name)).toBe(docker.ContainerState.Running);
        expect(await isClaudeRunningInPen(name)).toBe(true);
    }, 600_000);

    it('with --all stops the idle pens, and leaves the one Claude is working in', async () => {
        const idle = pens.nameFor('idle');
        await startPen({ record: await clonePlayground({ name: idle, branch: 'simple' }) });
        expect(runPen('stop', '--all').status).toBe(1);
        expect(await readState(idle)).toBe(docker.ContainerState.Exited);
        expect(await isClaudeRunningInPen(name)).toBe(true);
    }, 60_000);

    it('with --force has the helper stop Claude, then stops the container', async () => {
        const result = runPen('stop', name, '--force');
        expect(result.status).toBe(0);
        expect(await claude.waitFor('PEN_EXIT=')).toContain('PEN_EXIT=0');
        expect(await readState(name)).toBe(docker.ContainerState.Exited);

        expect(runPen('stop', name).status).toBe(0);
        expect(runPen('stop', '--all').status).toBe(0);
    }, 60_000);

    it('asks for a name or --all, not both or neither', () => {
        for (const args of [[], [name, '--all']]) {
            expect(runPen('stop', ...args).status).toBe(2);
        }
    });
});
