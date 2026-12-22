import { PenError } from '../../platform/errors/index.js';
import { runWithLock } from '../../platform/lock/index.js';
import { penPaths } from '../pen-records/index.js';
import type { RunWithPenLockParams } from './types.js';

/** Enough for quick commands, like two shells opened at once. */
const WAIT_MS = 3000;

export class PenBusyError extends PenError {
    constructor(name: string) {
        super({
            message: `another pen command is working on ${name}.`,
            hint: 'Wait for it to finish, then try again.',
        });
        this.name = 'PenBusyError';
    }
}

/** Keeps other pen commands from changing the pen in the meantime. */
export function runWithPenLock<Result>({ name, run }: RunWithPenLockParams<Result>): Promise<Result> {
    return runWithLock({
        name: penPaths(name).penFolder,
        waitMs: WAIT_MS,
        createBusyError: () => new PenBusyError(name),
        run,
    });
}
