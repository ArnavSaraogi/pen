import { homedir } from 'node:os';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RunningPen } from '../../src/modules/run-in-pen/index.js';
import { clonePlayground, runScript, startPen, useTestPens } from './helpers/index.js';

const pens = useTestPens();
let first: RunningPen;
let second: RunningPen;

async function makePen(label: string): Promise<RunningPen> {
    return startPen({ record: await clonePlayground({ name: pens.nameFor(label), branch: 'simple' }) });
}

beforeAll(async () => {
    [first, second] = await Promise.all([makePen('one'), makePen('two')]);
}, 120_000);

describe('two pens of the same repo', () => {
    it('can each run a server on the same port', async () => {
        for (const pen of [first, second]) {
            const server = `require("http").createServer((_, answer) => answer.end("${pen.name}")).listen(3000)`;
            await runScript({ pen, script: `nohup node -e '${server}' > /dev/null 2>&1 &` });
        }
        for (const pen of [first, second]) {
            const script = 'curl --silent --retry 20 --retry-delay 1 --retry-connrefused localhost:3000';
            expect(await runScript({ pen, script })).toBe(pen.name);
        }
    }, 60_000);

    it("don't see each other's files, branches or Claude data", async () => {
        await runScript({
            pen: first,
            script: 'git switch --quiet --create only-in-first && touch only-in-first ~/.claude/only-in-first /tmp/only-in-first',
        });
        const script = 'find / -name only-in-first 2>/dev/null; git branch --list only-in-first';
        expect(await runScript({ pen: first, script })).not.toBe('');
        expect(await runScript({ pen: second, script })).toBe('');
    }, 60_000);

    it("can't see your home folder", async () => {
        const script = `test -e '${homedir()}' && echo visible || echo hidden`;
        expect(await runScript({ pen: first, script })).toBe('hidden');
    });
});
