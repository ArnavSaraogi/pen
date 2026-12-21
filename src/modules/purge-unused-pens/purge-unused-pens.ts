import { isDailyJobDue, markDailyJobDone } from '../../platform/daily-jobs/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { PenDataPart, deletePenData } from '../delete-pen-data/index.js';
import { hasClone, listPenRecords, type PenRecord } from '../pen-records/index.js';
import type {
    ChoosePensToPurgeParams,
    PurgeUnusedPensOnceADayParams,
    PurgeUnusedPensOnceADayResult,
    PurgeUnusedPensParams,
} from './types.js';

/** Claude's own default for keeping chats. */
export const KEEP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const PURGE_JOB = 'pruned';
const PURGE_PARTS = [
    PenDataPart.DockerObjects,
    PenDataPart.GeneratedConfig,
    PenDataPart.Clone,
    PenDataPart.PenFolder,
    PenDataPart.BuildLog,
];

export function choosePensToPurge({ candidates, now }: ChoosePensToPurgeParams): readonly PenRecord[] {
    return candidates
        .filter(
            ({ record, isRemoved }) => isRemoved && now.getTime() - Date.parse(record.lastUsed) > KEEP_DAYS * DAY_MS,
        )
        .map(({ record }) => record);
}

export async function purgeUnusedPens({ keptNames, isAutomatic }: PurgeUnusedPensParams): Promise<readonly string[]> {
    const candidates = listPenRecords()
        .records.filter((record) => !keptNames.includes(record.name))
        .map((record) => ({ record, isRemoved: !hasClone(record) }));
    const purged: string[] = [];
    for (const record of choosePensToPurge({ candidates, now: new Date() })) {
        await deletePenData({ name: record.name, parts: PURGE_PARTS });
        writeLogEntry(
            `purged pen ${record.name}${isAutomatic ? ' automatically' : ''} (removed, last used ${record.lastUsed.slice(0, 10)})`,
        );
        purged.push(record.name);
    }
    return purged;
}

export async function purgeUnusedPensOnceADay({
    keptNames,
}: PurgeUnusedPensOnceADayParams): Promise<PurgeUnusedPensOnceADayResult> {
    if (!isDailyJobDue(PURGE_JOB)) return { purged: [], problem: undefined };
    markDailyJobDone(PURGE_JOB);
    try {
        return { purged: await purgeUnusedPens({ keptNames, isAutomatic: true }), problem: undefined };
    } catch (error) {
        if (!(error instanceof PenError)) throw error;
        return { purged: [], problem: error.message };
    }
}
