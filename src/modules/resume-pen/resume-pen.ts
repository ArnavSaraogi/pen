import { ClaudeAlreadyOpenError } from '../claude-in-pen/index.js';
import { runWithPenLock } from '../pen-lock/index.js';
import { readPenRecord } from '../pen-records/index.js';
import { PenState, readPenStatus } from '../pen-status/index.js';
import { preparePen } from '../prepare-pen/index.js';
import type { RunningPen } from '../run-in-pen/index.js';
import type { ResumePenParams } from './types.js';

async function resumePenWithLock({ name, onProgress }: ResumePenParams): Promise<RunningPen> {
    const record = readPenRecord(name);
    const { state } = await readPenStatus(record);
    if (state === PenState.Active) throw new ClaudeAlreadyOpenError(name);
    return preparePen({ record, onProgress });
}

export function resumePen(params: ResumePenParams): Promise<RunningPen> {
    return runWithPenLock({ name: params.name, run: () => resumePenWithLock(params) });
}
