import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { stopClaude } from '../claude-in-pen/index.js';
import { PenBusyError, runWithPenLock } from '../pen-lock/index.js';
import { listPenRecords, readPenRecord } from '../pen-records/index.js';
import { PenState, readPenStatus } from '../pen-status/index.js';
import { StopPenOutcome, type StopAllPensParams, type StopAllPensResult, type StopPenParams } from './types.js';

export class ClaudeWorkingError extends PenError {
    constructor(names: readonly string[]) {
        super({
            message: `${claude.NAME} is working in ${names.join(', ')}.`,
            hint: `Let ${claude.NAME} finish, or add --force to stop it anyway.`,
        });
        this.name = 'ClaudeWorkingError';
    }
}

async function stopContainer({ name, isForced }: StopPenParams): Promise<StopPenOutcome> {
    const { state, runningContainerId } = await readPenStatus(readPenRecord(name));
    if (runningContainerId === undefined) {
        return state === PenState.Removed ? StopPenOutcome.Removed : StopPenOutcome.AlreadyStopped;
    }
    const isWorking = state === PenState.Active;
    if (isWorking) {
        if (!isForced) throw new ClaudeWorkingError([name]);
        await stopClaude(runningContainerId);
    }
    await docker.stopContainer(runningContainerId);
    writeLogEntry(`stopped pen ${name}${isWorking ? ` (${claude.NAME} was working, --force)` : ''}`);
    return StopPenOutcome.Stopped;
}

export function stopPen(params: StopPenParams): Promise<StopPenOutcome> {
    return runWithPenLock({ name: params.name, run: () => stopContainer(params) });
}

export async function stopAllPens({ isForced }: StopAllPensParams): Promise<StopAllPensResult> {
    const stopped: string[] = [];
    const working: string[] = [];
    const busy: string[] = [];
    for (const { name } of listPenRecords().records) {
        try {
            if ((await stopPen({ name, isForced })) === StopPenOutcome.Stopped) stopped.push(name);
        } catch (error) {
            if (error instanceof ClaudeWorkingError) working.push(name);
            else if (error instanceof PenBusyError) busy.push(name);
            else throw error;
        }
    }
    return { stopped, working, busy };
}
