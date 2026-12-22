import * as github from '../../integrations/github/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { deleteWholePen } from '../delete-pen/index.js';
import { runWithPenLock } from '../pen-lock/index.js';
import { checkPenName, createPenRecord, isPenNameTaken, type PenRecord } from '../pen-records/index.js';
import { preparePen } from '../prepare-pen/index.js';
import { readGitHubToken, readSecrets } from '../secrets/index.js';
import { CreatePenOutcome, type CreatePenParams, type CreatePenResult } from './types.js';

async function createRecord({ repo, name, fromBranch }: CreatePenParams): Promise<PenRecord> {
    const token = readGitHubToken(readSecrets());
    const { fullName, defaultBranch } = await github.readRepository({ token, repo });
    if (fromBranch !== undefined && !(await github.hasBranch({ token, repo: fullName, branch: fromBranch }))) {
        throw new PenError({
            message: `${fullName} has no branch ${fromBranch} on GitHub.`,
            hint: 'Check the branch name, or leave out --from to start from the default branch.',
        });
    }
    return createPenRecord({ name, repo: fullName, startBranch: fromBranch ?? defaultBranch });
}

/** The start log stays, for errors that point to it. */
async function deleteFailedPen({ name, error }: { name: string; error: unknown }): Promise<void> {
    const reason = error instanceof Error ? error.message : String(error);
    writeLogEntry(`pen new for ${name} failed: ${reason}`);
    try {
        await deleteWholePen({ name, isStartLogKept: true });
    } catch (deleteError) {
        const deleteReason = deleteError instanceof Error ? deleteError.message : String(deleteError);
        throw new PenError({
            message: reason,
            hint: `Deleting the unfinished pen failed too: ${deleteReason}\nDelete it with \`pen rm ${name} --force --purge\`.`,
        });
    }
}

async function createPenWithLock(params: CreatePenParams): Promise<CreatePenResult> {
    const { name, signal, onProgress } = params;
    if (isPenNameTaken(name)) {
        throw new PenError({
            message: `the name ${name} is already used on this machine.`,
            hint: `Pick another name, or run \`pen ls --all\` to see the pens here (\`pen rm ${name} --purge\` frees a name).`,
        });
    }
    const record = await createRecord(params);
    try {
        const pen = await preparePen({ record, signal, onProgress });
        writeLogEntry(`created pen ${name} from ${record.repo} (${record.startBranch})`);
        return { outcome: CreatePenOutcome.Created, pen };
    } catch (error) {
        if (signal.aborted) {
            writeLogEntry(`pen new for ${name} was interrupted`);
            return { outcome: CreatePenOutcome.Interrupted };
        }
        await deleteFailedPen({ name, error });
        throw error;
    }
}

export async function createPen(params: CreatePenParams): Promise<CreatePenResult> {
    checkPenName(params.name);
    return runWithPenLock({ name: params.name, run: () => createPenWithLock(params) });
}
