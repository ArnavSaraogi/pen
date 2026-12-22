import { countPenUnsavedWork } from '../count-unsaved-work/index.js';
import { hasClone, listPenRecords, type PenRecord } from '../pen-records/index.js';
import { PenState, listPenStatuses } from '../pen-status/index.js';
import type { ListPensParams, ListPensResult, ListedPen } from './types.js';

async function readUnsavedWork(record: PenRecord): Promise<Pick<ListedPen, 'unsavedWork' | 'unsavedWorkProblem'>> {
    if (!hasClone(record)) return { unsavedWork: undefined, unsavedWorkProblem: undefined };
    try {
        return { unsavedWork: await countPenUnsavedWork(record), unsavedWorkProblem: undefined };
    } catch (error) {
        const problem = error instanceof Error ? error.message : String(error);
        return { unsavedWork: undefined, unsavedWorkProblem: problem };
    }
}

export async function listPens({ isRemovedIncluded }: ListPensParams): Promise<ListPensResult> {
    const { records, unreadable } = listPenRecords();
    const sorted = [...records].sort((first, second) => first.created.localeCompare(second.created));
    const statuses = await listPenStatuses(sorted);
    const listed = await Promise.all(
        sorted.map(async (record, index) => ({
            record,
            state: statuses[index]?.state ?? PenState.Removed,
            ...(await readUnsavedWork(record)),
        })),
    );
    const pens = listed.filter((pen) => isRemovedIncluded || pen.state !== PenState.Removed);
    return { pens, hiddenCount: listed.length - pens.length, unreadable };
}
