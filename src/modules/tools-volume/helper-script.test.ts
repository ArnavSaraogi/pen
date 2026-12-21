import { spawn, spawnSync, type ChildProcess, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { HELPER_ALREADY_RUNNING, HELPER_SCRIPT, HELPER_VERSION } from './helper-script.js';

let folder: string;
let script: string;
let record: string;

beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'pen-helper-'));
    script = join(folder, 'pen-helper');
    record = join(folder, 'record', 'agent');
    writeFileSync(script, HELPER_SCRIPT, { mode: 0o755 });
});

function helper(...args: string[]): SpawnSyncReturns<string> {
    return spawnSync(script, args, { env: { ...process.env, PEN_HELPER_RECORD: record }, encoding: 'utf8' });
}

async function until(check: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 100 && !check(); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(check()).toBe(true);
}

function start(...program: string[]): { child: ChildProcess; exited: Promise<NodeJS.Signals | null> } {
    const child = spawn(script, ['run', ...program], {
        env: { ...process.env, PEN_HELPER_RECORD: record },
        stdio: 'ignore',
    });
    const exited = new Promise<NodeJS.Signals | null>((resolve) => {
        child.on('exit', (_code, signal) => {
            resolve(signal);
        });
    });
    return { child, exited };
}

describe("pen's helper", () => {
    it('reports its version', () => {
        expect(helper('version').stdout.trim()).toBe(String(HELPER_VERSION));
    });

    it('reports nothing running before anything was started', () => {
        expect(helper('status').status).toBe(1);
        expect(helper('stop').status).toBe(0);
    });

    it('records the program it becomes, and stops it with a hangup', async () => {
        const { child, exited } = start('sleep', '30');
        await until(() => existsSync(record));
        expect(readFileSync(record, 'utf8').split(' ')[0]).toBe(String(child.pid));
        expect(helper('status').status).toBe(0);

        expect(helper('stop').status).toBe(0);
        expect(await exited).toBe('SIGHUP');
        expect(helper('status').status).toBe(1);
    });

    it('refuses to start a second program while the first is running', async () => {
        const { exited } = start('sleep', '30');
        await until(() => helper('status').status === 0);
        const second = helper('run', 'true');
        expect(second.status).toBe(HELPER_ALREADY_RUNNING);
        expect(second.stderr).toContain('already running');
        helper('stop');
        await exited;
    });

    it("isn't fooled by a recycled process ID", () => {
        spawnSync('mkdir', ['-p', join(folder, 'record')]);
        writeFileSync(record, `${process.pid} 1\n`);
        expect(helper('status').status).toBe(1);
    });

    it('escalates to TERM and KILL for a program that ignores hangups', async () => {
        const { exited } = start('sh', '-c', 'trap "" HUP; while :; do sleep 0.1; done');
        await until(() => helper('status').status === 0);
        expect(helper('stop').status).toBe(0);
        expect(await exited).toBe('SIGTERM');
    });
});
