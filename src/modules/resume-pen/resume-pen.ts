import { mkdirSync } from 'node:fs';
import * as claude from '../../integrations/claude/index.js';
import * as git from '../../integrations/git/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { readConfig } from '../config/index.js';
import { PenDataPart, deletePenData } from '../delete-pen-data/index.js';
import { runWithPenLock } from '../pen-lock/index.js';
import { cloneFolder, hasClone, penPaths, readPenRecord, updatePenRecord } from '../pen-records/index.js';
import { PenState, readPenStatus } from '../pen-status/index.js';
import { updateToolsOnceADay } from '../tools-volume/index.js';
import { checkPenRunningLimit } from '../check-pen-running-limit/index.js';
import { readClaudeToken, readGitHubToken, readSecrets } from '../secrets/index.js';
import { startPenContainer, type StartedContainer } from '../start-pen-container/index.js';
import {
    ResumePenStep,
    type BranchToResume,
    type DetermineBranchToResumeParams,
    type ResumePenParams,
} from './types.js';

export async function determineBranchToResume({
    token,
    record,
}: DetermineBranchToResumeParams): Promise<BranchToResume> {
    const wanted = record.removedBranch;
    if (wanted === undefined || wanted === record.startBranch) return { branch: record.startBranch };
    if (await github.hasBranch({ token, repo: record.repo, branch: wanted })) return { branch: wanted };
    return { branch: record.startBranch, goneBranch: wanted };
}

async function prepareToResume({ name, onProgress }: ResumePenParams): Promise<StartedContainer> {
    const record = readPenRecord(name);
    const secrets = readSecrets();
    const token = readGitHubToken(secrets);
    readClaudeToken(secrets);
    const config = readConfig();

    const { state, runningContainerId } = await readPenStatus(record);
    if (state === PenState.Active) {
        throw new PenError({
            message: `${claude.NAME} is already open for ${name} in another terminal.`,
            hint: `Switch to that terminal. To stop ${claude.NAME} from here instead, run \`pen stop ${name} --force\`.`,
        });
    }
    if (runningContainerId === undefined) await checkPenRunningLimit({ config, name });

    if (!hasClone(record)) {
        const { branch, goneBranch } = await determineBranchToResume({ token, record });
        if (goneBranch !== undefined) {
            onProgress({ step: ResumePenStep.BranchGone, branch: goneBranch, startBranch: record.startBranch });
        }
        await deletePenData({ name, parts: [PenDataPart.Container, PenDataPart.Clone] });
        mkdirSync(penPaths(name).cloneParentFolder, { recursive: true });
        onProgress({ step: ResumePenStep.Cloning, repo: record.repo, branch });
        await git.cloneRepository({ token, repo: record.repo, branch, folder: cloneFolder(record) });
        updatePenRecord({ name, changes: { removedBranch: undefined } });
        writeLogEntry(`cloned ${record.repo} (${branch}) again for pen ${name}`);
    }

    await updateToolsOnceADay({ githubToken: token, onProgress });
    return startPenContainer({ record, config, secrets, onProgress });
}

export function resumePen(params: ResumePenParams): Promise<StartedContainer> {
    return runWithPenLock({ name: params.name, run: () => prepareToResume(params) });
}
