import { mkdirSync } from 'node:fs';
import * as claude from '../../integrations/claude/index.js';
import * as git from '../../integrations/git/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { isClaudeRunning } from '../claude-in-pen/index.js';
import { readConfig } from '../config/index.js';
import { PenDataPart, deletePenData } from '../delete-pen-data/index.js';
import { findMainContainer, isContainerRunning } from '../pen-docker-objects/index.js';
import { cloneFolder, hasClone, penPaths, readPenRecord, writePenRecord } from '../pen-records/index.js';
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

export async function resumePen({ name, onProgress }: ResumePenParams): Promise<StartedContainer> {
    const record = readPenRecord(name);
    const secrets = readSecrets();
    const token = readGitHubToken(secrets);
    readClaudeToken(secrets);
    const config = readConfig();

    const container = await findMainContainer(name);
    const isRunning = container !== undefined && isContainerRunning(container);
    if (isRunning && (await isClaudeRunning(container.id))) {
        throw new PenError({
            message: `${claude.NAME} is already open for ${name} in another terminal.`,
            hint: `Switch to that terminal. To stop ${claude.NAME} from here instead, run \`pen stop ${name} --force\`.`,
        });
    }
    if (!isRunning) await checkPenRunningLimit({ config, name });

    if (!hasClone(record)) {
        const { branch, goneBranch } = await determineBranchToResume({ token, record });
        if (goneBranch !== undefined) {
            onProgress({ step: ResumePenStep.BranchGone, name, branch: goneBranch, startBranch: record.startBranch });
        }
        await deletePenData({ name, parts: [PenDataPart.DockerObjects, PenDataPart.Clone] });
        mkdirSync(penPaths(name).cloneParentFolder, { recursive: true });
        onProgress({ step: ResumePenStep.Cloning, repo: record.repo, branch });
        await git.cloneRepository({ token, repo: record.repo, branch, folder: cloneFolder(record) });
        writeLogEntry(`cloned ${record.repo} (${branch}) again for pen ${name}`);
    }

    await updateToolsOnceADay({ githubToken: token, onProgress });
    const started = await startPenContainer({
        record: { ...record, removedBranch: undefined },
        config,
        secrets,
        onProgress,
    });
    writePenRecord(started.record);
    return started;
}
