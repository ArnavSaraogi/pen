import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import type { RunWithLockParams } from './types.js';

const RETRY_MS = 100;

/** A leading NUL makes a socket without a file. Linux allows 107 characters. */
export function lockSocketName(name: string): string {
    return `\0lock-${createHash('sha256').update(name).digest('hex')}`;
}

/** Linux frees the socket when the process ends, however it ends. */
function findFreeLock(name: string): Promise<Server | undefined> {
    return new Promise((resolve, reject) => {
        const server = createServer();
        server.once('error', (error: NodeJS.ErrnoException) => {
            if (error.code === 'EADDRINUSE') resolve(undefined);
            else reject(error);
        });
        server.listen(lockSocketName(name), () => {
            server.unref();
            resolve(server);
        });
    });
}

/** One process at a time runs with the lock of this name. */
export async function runWithLock<Result>({
    name,
    waitMs,
    createBusyError,
    run,
}: RunWithLockParams<Result>): Promise<Result> {
    const deadline = Date.now() + waitMs;
    let lock = await findFreeLock(name);
    while (lock === undefined) {
        if (Date.now() >= deadline) throw createBusyError();
        await setTimeout(RETRY_MS);
        lock = await findFreeLock(name);
    }
    try {
        return await run();
    } finally {
        lock.close();
    }
}
