import { isClaudeRunning } from '../claude-in-pen/index.js';
import { findPenContainer, isContainerRunning, listPenContainers, type PenContainer } from '../pen-containers/index.js';
import { hasClone, type PenRecord } from '../pen-records/index.js';
import { PenState, type DeterminePenStateParams, type PenStatus } from './types.js';

export function determinePenState(facts: DeterminePenStateParams): PenState {
    if (facts.isClaudeRunning) return PenState.Active;
    if (!facts.hasClone) return PenState.Removed;
    return facts.isContainerRunning ? PenState.Idle : PenState.Stopped;
}

async function readStatus({
    record,
    container,
}: {
    record: PenRecord;
    container: PenContainer | undefined;
}): Promise<PenStatus> {
    const runningContainerId = container !== undefined && isContainerRunning(container) ? container.id : undefined;
    const state = determinePenState({
        hasClone: hasClone(record),
        isContainerRunning: runningContainerId !== undefined,
        isClaudeRunning: runningContainerId !== undefined && (await isClaudeRunning(runningContainerId)),
    });
    return { state, runningContainerId };
}

export async function readPenStatus(record: PenRecord): Promise<PenStatus> {
    return readStatus({ record, container: await findPenContainer(record.name) });
}

/** In the order of the records. */
export async function listPenStatuses(records: readonly PenRecord[]): Promise<readonly PenStatus[]> {
    const containers = await listPenContainers();
    return Promise.all(records.map((record) => readStatus({ record, container: containers.get(record.name) })));
}
