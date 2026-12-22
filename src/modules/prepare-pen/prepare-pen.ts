import { mkdirSync } from 'node:fs';
import * as git from '../../integrations/git/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { formatCount } from '../../platform/text/index.js';
import { checkMachine } from '../base-image/index.js';
import { readConfig } from '../config/index.js';
import { deleteContainerAndClone } from '../delete-pen/index.js';
import { checkDotfiles, findDotfiles } from '../dotfiles/index.js';
import { updateClaudeOnceADay } from '../install-claude/index.js';
import { listRunningPenNames } from '../pen-containers/index.js';
import { cloneFolder, hasClone, penPaths, updatePenRecord } from '../pen-records/index.js';
import type { RunningPen } from '../run-in-pen/index.js';
import { readClaudeToken, readGitHubToken, readSecrets } from '../secrets/index.js';
import { startPenContainer } from '../start-pen-container/index.js';
import {
    PreparePenStep,
    type CheckRunningLimitParams,
    type CloneForPenParams,
    type DetermineBranchParams,
    type DetermineBranchResult,
    type PreparePenParams,
} from './types.js';

async function checkRunningLimit({ config, name }: CheckRunningLimitParams): Promise<void> {
    if (config.maxRunning === undefined) return;
    const running = await listRunningPenNames();
    if (running.includes(name) || running.length < config.maxRunning) return;
    throw new PenError({
        message: `${formatCount({ count: running.length, noun: 'pen' })} ${running.length === 1 ? 'is' : 'are'} running, the most maxRunning in config.json allows.`,
        hint: `Stop one with \`pen stop <name>\` (running: ${running.join(', ')}), or raise maxRunning.`,
    });
}

/** The branch a removed pen was on, or the one it started from. */
async function determineBranch({ token, record }: DetermineBranchParams): Promise<DetermineBranchResult> {
    const wanted = record.removedBranch;
    if (wanted === undefined || wanted === record.startBranch) return { branch: record.startBranch };
    if (await github.hasBranch({ token, repo: record.repo, branch: wanted })) return { branch: wanted };
    return { branch: record.startBranch, goneBranch: wanted };
}

async function cloneForPen({ token, record, onProgress }: CloneForPenParams): Promise<void> {
    const { name, repo, startBranch } = record;
    const { branch, goneBranch } = await determineBranch({ token, record });
    if (goneBranch !== undefined) onProgress({ step: PreparePenStep.BranchGone, branch: goneBranch, startBranch });
    await deleteContainerAndClone(name);
    mkdirSync(penPaths(name).cloneParentFolder, { recursive: true });
    onProgress({ step: PreparePenStep.Cloning, repo, branch });
    await git.cloneRepository({ token, repo, branch, folder: cloneFolder(record) });
    updatePenRecord({ name, changes: { removedBranch: undefined } });
    writeLogEntry(`cloned ${repo} (${branch}) for pen ${name}`);
}

/** Gives the pen what it's missing: a clone, Claude Code and a running container. */
export async function preparePen({ record, signal, onProgress }: PreparePenParams): Promise<RunningPen> {
    checkMachine();
    const secrets = readSecrets();
    const token = readGitHubToken(secrets);
    readClaudeToken(secrets);
    const config = readConfig();
    await checkRunningLimit({ config, name: record.name });

    if (!hasClone(record)) {
        const dotfiles = findDotfiles(config);
        if (dotfiles !== undefined) checkDotfiles(dotfiles);
        await cloneForPen({ token, record, onProgress });
        signal?.throwIfAborted();
    }
    await updateClaudeOnceADay({ onProgress });
    signal?.throwIfAborted();
    const pen = await startPenContainer({ record, config, secrets, signal, onProgress });
    signal?.throwIfAborted();
    return pen;
}
