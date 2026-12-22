import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { lockSocketName, runWithLock } from './lock.js';

/** Lock names are shared by every process on the machine. */
const PREFIX = `test-${process.pid}`;

const createBusyError = () => new Error('busy');

function lock({ name, waitMs = 0, run }: { name: string; waitMs?: number; run: () => Promise<string> }) {
    return runWithLock({ name, waitMs, createBusyError, run });
}

describe('a lock', () => {
    it('keeps others out until it is released, also after an error', async () => {
        const failing = lock({
            name: `${PREFIX}-one`,
            run: async () => {
                await expect(lock({ name: `${PREFIX}-one`, run: () => Promise.resolve('second') })).rejects.toThrow(
                    'busy',
                );
                expect(await lock({ name: `${PREFIX}-other`, run: () => Promise.resolve('other') })).toBe('other');
                throw new Error('failed');
            },
        });
        await expect(failing).rejects.toThrow('failed');
        expect(await lock({ name: `${PREFIX}-one`, run: () => Promise.resolve('next') })).toBe('next');
    });

    it('can be waited for', async () => {
        const first = lock({ name: `${PREFIX}-wait`, run: () => setTimeout(300, 'first') });
        const second = lock({ name: `${PREFIX}-wait`, waitMs: 5000, run: () => Promise.resolve('second') });
        expect(await Promise.all([first, second])).toEqual(['first', 'second']);
    });

    it('is free again after the process holding it is killed', async () => {
        const script =
            "require('node:net').createServer().listen(JSON.parse(process.argv[1]), () => console.log('on'))";
        const holder = spawn(process.execPath, ['-e', script, JSON.stringify(lockSocketName(`${PREFIX}-killed`))], {
            stdio: ['ignore', 'pipe', 'inherit'],
        });
        await once(holder.stdout, 'data');
        const run = () => Promise.resolve('free');
        await expect(lock({ name: `${PREFIX}-killed`, run })).rejects.toThrow('busy');
        holder.kill('SIGKILL');
        await once(holder, 'close');
        expect(await lock({ name: `${PREFIX}-killed`, run })).toBe('free');
    });
});
