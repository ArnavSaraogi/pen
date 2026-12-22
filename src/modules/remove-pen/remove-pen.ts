import * as claude from '../../integrations/claude/index.js';
import * as git from '../../integrations/git/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { deleteContainerAndClone, deleteWholePen } from '../delete-pen/index.js';
import { runWithPenLock } from '../pen-lock/index.js';
import { cloneFolder, hasClone, readPenRecord, updatePenRecord } from '../pen-records/index.js';
import { PenState, readPenStatus } from '../pen-status/index.js';
import { countPenUnsavedWork, type UnsavedWork } from '../count-unsaved-work/index.js';
import { ClaudeWorkingError, stopPenContainer } from '../stop-pen/index.js';
import { RemovePenOutcome, type FindWorkAtRiskParams, type RemovePenParams } from './types.js';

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

async function findWorkAtRisk({ record, isForced }: FindWorkAtRiskParams): Promise<string | undefined> {
    if (!hasClone(record)) return undefined;
    try {
        return describeWorkAtRisk(await countPenUnsavedWork(record));
    } catch (error) {
        if (isForced) return 'unknown (git failed)';
        const reason = error instanceof Error ? error.message : String(error);
        throw new PenError({
            message: `couldn't check ${record.name} for work that isn't on GitHub: ${reason}`,
            hint: `Look in \`pen shell ${record.name}\`, or add --force to remove it anyway.`,
        });
    }
}

async function removePenWithLock({ name, isForced, isPurged }: RemovePenParams): Promise<RemovePenOutcome> {
    const record = readPenRecord(name);
    const isCloned = hasClone(record);
    const status = await readPenStatus(record);
    const isWorking = status.state === PenState.Active;
    if (isWorking && !isForced) throw new ClaudeWorkingError([name]);
    const workAtRisk = await findWorkAtRisk({ record, isForced });
    if (workAtRisk !== undefined && !isForced) {
        throw new PenError({
            message: `${name} has work that isn't on GitHub: ${workAtRisk}.`,
            hint: `Commit and push it (in \`pen shell ${name}\`, or ask ${claude.NAME}), or add --force to delete it anyway.`,
        });
    }

    await stopPenContainer(status);
    const lost = [
        ...(isWorking ? [`${claude.NAME} was working`] : []),
        ...(workAtRisk === undefined ? [] : [`deleted ${workAtRisk}`]),
    ];
    const forced = lost.length > 0 ? ` (with --force: ${lost.join('; ')})` : '';
    if (isPurged) {
        await deleteWholePen({ name });
        writeLogEntry(`purged pen ${name}${forced}`);
        return RemovePenOutcome.Purged;
    }
    if (!isCloned) {
        await deleteContainerAndClone(name);
        return RemovePenOutcome.AlreadyRemoved;
    }
    const removedBranch = await git.findCurrentBranch(cloneFolder(record));
    updatePenRecord({ name, changes: { removedBranch } });
    await deleteContainerAndClone(name);
    writeLogEntry(`removed pen ${name}${removedBranch === undefined ? '' : ` (on ${removedBranch})`}${forced}`);
    return RemovePenOutcome.Removed;
}

export function removePen(params: RemovePenParams): Promise<RemovePenOutcome> {
    return runWithPenLock({ name: params.name, run: () => removePenWithLock(params) });
}
