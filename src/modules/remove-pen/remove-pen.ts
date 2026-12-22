import * as claude from '../../integrations/claude/index.js';
import * as git from '../../integrations/git/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { stopClaude } from '../claude-in-pen/index.js';
import { PenDataPart, deletePenData } from '../delete-pen-data/index.js';
import { runWithPenLock } from '../pen-lock/index.js';
import { cloneFolder, hasClone, readPenRecord, updatePenRecord } from '../pen-records/index.js';
import { PenState, readPenStatus } from '../pen-status/index.js';
import { countPenUnsavedWork, type UnsavedWork } from '../count-unsaved-work/index.js';
import { RemovePenOutcome, type RemovePenParams } from './types.js';

const REMOVE_PARTS = [PenDataPart.Container, PenDataPart.Clone];
const PURGE_PARTS = [...REMOVE_PARTS, PenDataPart.PenFolder, PenDataPart.StartLog];

export function describeWorkAtRisk(work: UnsavedWork): string | undefined {
    const parts: string[] = [];
    if (work.changedFiles > 0) parts.push(`${work.changedFiles} changed file${work.changedFiles === 1 ? '' : 's'}`);
    if (work.unpushed.length > 0) {
        const where = work.unpushed
            .map(({ branch, commits }) => `${branch} (${commits} commit${commits === 1 ? '' : 's'})`)
            .join(', ');
        parts.push(`commits that aren't on GitHub on ${where}`);
    }
    return parts.length === 0 ? undefined : parts.join(', and ');
}

async function removePenWithLock({ name, isForced, isPurged }: RemovePenParams): Promise<RemovePenOutcome> {
    const record = readPenRecord(name);
    const isCloned = hasClone(record);
    const { state, runningContainerId } = await readPenStatus(record);
    const isWorking = state === PenState.Active;

    let atRisk: string | undefined;
    if (isCloned) {
        try {
            atRisk = describeWorkAtRisk(await countPenUnsavedWork(record));
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            if (!isForced) {
                throw new PenError({
                    message: `couldn't check ${name} for work that isn't on GitHub: ${reason}`,
                    hint: `Look in \`pen shell ${name}\`, or add --force to remove it anyway.`,
                });
            }
            atRisk = 'unknown (git failed)';
        }
    }
    if (!isForced) {
        if (isWorking) {
            throw new PenError({
                message: `${claude.NAME} is working in ${name}.`,
                hint: `Let ${claude.NAME} finish and quit it, or add --force to remove the pen anyway.`,
            });
        }
        if (atRisk !== undefined) {
            throw new PenError({
                message: `${name} has work that isn't on GitHub: ${atRisk}.`,
                hint: `Commit and push it (in \`pen shell ${name}\`, or ask ${claude.NAME}), or add --force to delete it anyway.`,
            });
        }
    }

    let branch = record.removedBranch;
    if (isCloned && !isPurged) {
        branch = await git.findCurrentBranch(cloneFolder(record));
        updatePenRecord({ name, changes: { removedBranch: branch } });
    }
    if (isWorking && runningContainerId !== undefined) await stopClaude(runningContainerId);
    await deletePenData({ name, parts: isPurged ? PURGE_PARTS : REMOVE_PARTS });

    const lost = [
        isWorking ? `${claude.NAME} was working` : '',
        atRisk === undefined ? '' : `deleted ${atRisk}`,
    ].filter((part) => part !== '');
    const forced = isForced && lost.length > 0 ? ` (with --force: ${lost.join('; ')})` : '';
    if (isPurged) {
        writeLogEntry(`purged pen ${name}${forced}`);
        return RemovePenOutcome.Purged;
    }
    if (!isCloned) return RemovePenOutcome.AlreadyRemoved;
    writeLogEntry(`removed pen ${name}${branch === undefined ? '' : ` (on ${branch})`}${forced}`);
    return RemovePenOutcome.Removed;
}

export function removePen(params: RemovePenParams): Promise<RemovePenOutcome> {
    return runWithPenLock({ name: params.name, run: () => removePenWithLock(params) });
}
