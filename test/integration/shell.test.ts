import { renameSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASE_IMAGE, PEN_USER } from '../../src/modules/base-image/index.js';
import { findPenContainer, isContainerRunning } from '../../src/modules/pen-containers/index.js';
import { cloneFolder, findPenRecord } from '../../src/modules/pen-records/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_PROMPT,
    PLAYGROUND_WORKSPACE,
    isClaudeRunningInPen,
    runDocker,
    runPen,
    useTestPens,
} from './helpers/index.js';

const pens = useTestPens();
const name = pens.nameFor('shell');

describe('pen shell', () => {
    it('opens a shell next to Claude, with the tokens and tools', async () => {
        const claude = await pens.createPen(name);

        const shell = pens.openPen('shell', name);
        await shell.waitFor(PLAYGROUND_PROMPT);
        shell.typeLine(
            'clear; echo "IN=$PWD CFG=$CLAUDE_CONFIG_DIR"; command -v claude; command -v gh; test -n "$GH_TOKEN" && echo GH-TOKEN-SET',
        );
        let screen = await shell.waitFor(/^GH-TOKEN-SET/m);
        expect(screen).toContain(`IN=${PLAYGROUND_WORKSPACE} CFG=${PEN_USER.home}/.claude`);
        expect(screen).toContain('/opt/pen/bin/claude');
        expect(screen).toContain('/opt/pen/bin/gh');

        shell.typeLine('sleep 30');
        await new Promise((resolve) => setTimeout(resolve, 1000));
        shell.pressKeys('C-c');
        shell.typeLine('echo STILL-HERE; exit 4');
        screen = await shell.waitFor('PEN_EXIT=');
        expect(screen).toContain('STILL-HERE');
        expect(screen).toContain('PEN_EXIT=4');
        expect(await isClaudeRunningInPen(name)).toBe(true);
        claude.close();
    }, 600_000);

    it('starts a stopped container', async () => {
        const container = await findPenContainer(name);
        runDocker('stop', '-t', '1', container?.id ?? '');
        const shell = pens.openPen('shell', name);
        const screen = await shell.waitFor(PLAYGROUND_PROMPT);
        expect(screen).toContain('starting the container...');
        shell.typeLine('exit');
        await shell.waitFor('PEN_EXIT=0');
        const restarted = await findPenContainer(name);
        expect(restarted !== undefined && isContainerRunning(restarted)).toBe(true);
        expect(findPenRecord(name)?.image).toBe(BASE_IMAGE);
    }, 180_000);

    it('says to run pen resume first on a removed pen', () => {
        const clone = cloneFolder({ name, repo: PLAYGROUND });
        renameSync(clone, `${clone}-gone`);
        try {
            const result = runPen('shell', name);
            expect(result.status).toBe(1);
            expect(result.stderr).toContain(`${name} is removed.`);
            expect(result.stderr).toContain(`pen resume ${name}`);
        } finally {
            renameSync(`${clone}-gone`, clone);
        }
    });
});
