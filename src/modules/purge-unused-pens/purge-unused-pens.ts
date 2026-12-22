import { isDailyJobDue, markDailyJobDone } from '../../platform/daily-jobs/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { PenDataPart, deletePenData } from '../delete-pen-data/index.js';
import { PenBusyError, runWithPenLock } from '../pen-lock/index.js';
import { findPenRecord, hasClone, listPenRecords, type PenRecord } from '../pen-records/index.js';
import type {
    IsPurgeDueParams,
    PurgeUnusedPensOnceADayParams,
    PurgeUnusedPensOnceADayResult,
    PurgeUnusedPensParams,
} from './types.js';

/** Claude's own default for keeping chats. */
export const KEEP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const PURGE_JOB = 'pruned';
const PURGE_PARTS = [PenDataPart.Container, PenDataPart.Clone, PenDataPart.PenFolder, PenDataPart.StartLog];

export function isPurgeDue({ isRemoved, lastUsed, now }: IsPurgeDueParams): boolean {
    return isRemoved && now.getTime() - Date.parse(lastUsed) > KEEP_DAYS * DAY_MS;
}

function isPenPurgeDue(record: PenRecord): boolean {
    return isPurgeDue({ isRemoved: !hasClone(record), lastUsed: record.lastUsed, now: new Date() });
}

/** Checks again with the lock: the pen may have been resumed in the meantime. */
async function purgeIfStillDue(name: string): Promise<PenRecord | undefined> {
    const record = findPenRecord(name);
    if (record === undefined || !isPenPurgeDue(record)) return undefined;
    await deletePenData({ name, parts: PURGE_PARTS });
    return record;
}

export async function purgeUnusedPens({ keptNames, isAutomatic }: PurgeUnusedPensParams): Promise<readonly string[]> {
    const due = listPenRecords().records.filter((record) => !keptNames.includes(record.name) && isPenPurgeDue(record));
    const purged: string[] = [];
    for (const { name } of due) {
        try {
            const record = await runWithPenLock({ name, run: () => purgeIfStillDue(name) });
            if (record === undefined) continue;
            writeLogEntry(
                `purged pen ${name}${isAutomatic ? ' automatically' : ''} (removed, last used ${record.lastUsed.slice(0, 10)})`,
            );
            purged.push(name);
        } catch (error) {
            if (!(error instanceof PenBusyError)) throw error;
        }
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
