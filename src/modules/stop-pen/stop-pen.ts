import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { isClaudeRunning, stopClaude } from '../claude-in-pen/index.js';
import { isContainerRunning, listPenContainers } from '../pen-docker-objects/index.js';
import { hasClone, listPenRecords, readPenRecord } from '../pen-records/index.js';
import { StopPenOutcome, type StopAllPensParams, type StopAllPensResult, type StopPenParams } from './types.js';

enum StopAttempt {
    Stopped = 'stopped',
    NotRunning = 'not-running',
    ClaudeWorking = 'claude-working',
}

export function claudeWorkingError(names: readonly string[]): PenError {
    return new PenError({
        message: `${claude.NAME} is working in ${names.join(', ')}, and stopping would stop it mid-task.`,
        hint: `Let ${claude.NAME} finish, or add --force to stop it anyway.`,
    });
}

async function stopRunningContainers({ name, isForced }: StopPenParams): Promise<StopAttempt> {
    const running = (await listPenContainers(name)).filter(isContainerRunning);
    if (running.length === 0) return StopAttempt.NotRunning;
    const main = running.find((container) => container.isMain);
    const isWorking = main !== undefined && (await isClaudeRunning(main.id));
    if (isWorking && !isForced) return StopAttempt.ClaudeWorking;
    if (isWorking) await stopClaude(main.id);
    await docker.stopContainers(running.map((container) => container.id));
    writeLogEntry(`stopped pen ${name}${isWorking ? ` (${claude.NAME} was working, --force)` : ''}`);
    return StopAttempt.Stopped;
}

export async function stopPen({ name, isForced }: StopPenParams): Promise<StopPenOutcome> {
    const record = readPenRecord(name);
    const attempt = await stopRunningContainers({ name, isForced });
    switch (attempt) {
        case StopAttempt.Stopped:
            return StopPenOutcome.Stopped;
        case StopAttempt.NotRunning:
            return hasClone(record) ? StopPenOutcome.AlreadyStopped : StopPenOutcome.Removed;
        case StopAttempt.ClaudeWorking:
            throw claudeWorkingError([name]);
        default:
            return assertNever(attempt);
    }
}

export async function stopAllPens({ isForced }: StopAllPensParams): Promise<StopAllPensResult> {
    const stopped: string[] = [];
    const working: string[] = [];
    for (const { name } of listPenRecords().records) {
        const attempt = await stopRunningContainers({ name, isForced });
        switch (attempt) {
            case StopAttempt.Stopped:
                stopped.push(name);
                break;
            case StopAttempt.ClaudeWorking:
                working.push(name);
                break;
            case StopAttempt.NotRunning:
                break;
            default:
                assertNever(attempt);
        }
    }
    return { stopped, working };
}
