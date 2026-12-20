import { assertNever } from '../../platform/enums/index.js';
import { isClaudeRunning } from '../claude-in-pen/index.js';
import { countPenUnsavedWork, type UnsavedWork } from '../count-unsaved-work/index.js';
import { isContainerRunning, type PenContainer } from '../pen-docker-objects/index.js';
import { hasClone } from '../pen-records/index.js';
import {
    ContainerPresence,
    PenState,
    type DeterminePenStateParams,
    type PenStatus,
    type ReadPenStatusParams,
} from './types.js';

export function determinePenState({
    hasClone: isCloned,
    container,
    isClaudeRunning: isRunning,
}: DeterminePenStateParams): PenState {
    if (!isCloned) return PenState.Removed;
    switch (container) {
        case ContainerPresence.Stopped:
        case ContainerPresence.Missing:
            return PenState.Stopped;
        case ContainerPresence.Running:
            return isRunning ? PenState.Active : PenState.Idle;
        default:
            return assertNever(container);
    }
}

function determineContainerPresence(container: PenContainer | undefined): ContainerPresence {
    if (container === undefined) return ContainerPresence.Missing;
    return isContainerRunning(container) ? ContainerPresence.Running : ContainerPresence.Stopped;
}

export async function readPenStatus({ record, container }: ReadPenStatusParams): Promise<PenStatus> {
    const isCloned = hasClone(record);
    const presence = determineContainerPresence(container);
    const isRunning =
        container !== undefined && presence === ContainerPresence.Running ? await isClaudeRunning(container.id) : false;
    const state = determinePenState({ hasClone: isCloned, container: presence, isClaudeRunning: isRunning });
    let unsavedWork: UnsavedWork | undefined;
    let unsavedWorkProblem: string | undefined;
    if (isCloned) {
        try {
            unsavedWork = await countPenUnsavedWork({ record, container });
        } catch (error) {
            unsavedWorkProblem = error instanceof Error ? error.message : String(error);
        }
    }
    return { record, state, container, unsavedWork, unsavedWorkProblem };
}
