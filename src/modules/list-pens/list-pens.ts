import { listMainContainers } from '../pen-docker-objects/index.js';
import { listPenRecords } from '../pen-records/index.js';
import { PenState, readPenStatus } from '../read-pen-status/index.js';
import type { ListPensParams, ListPensResult } from './types.js';

export async function listPens({ isRemovedIncluded }: ListPensParams): Promise<ListPensResult> {
    const { records, unreadable } = listPenRecords();
    const sorted = [...records].sort((first, second) => first.created.localeCompare(second.created));
    const containers = await listMainContainers();
    const statuses = await Promise.all(
        sorted.map((record) => readPenStatus({ record, container: containers.get(record.name) })),
    );
    const pens = statuses.filter((status) => isRemovedIncluded || status.state !== PenState.Removed);
    return { pens, hiddenCount: statuses.length - pens.length, unreadable };
}
