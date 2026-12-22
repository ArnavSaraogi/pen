import { BaseImageStep } from '../../modules/base-image/index.js';
import { CreatePenStep, type CreatePenProgress } from '../../modules/create-pen/index.js';
import { CLAUDE, CLAUDE_PRODUCT, OpenClaudeStep, type OpenClaudeProgress } from '../../modules/claude-in-pen/index.js';
import { InstallClaudeStep } from '../../modules/install-claude/index.js';
import { ResumePenStep, type ResumePenProgress } from '../../modules/resume-pen/index.js';
import { StartPenContainerStep } from '../../modules/start-pen-container/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { printMessage } from '../terminal/index.js';

export type Progress = CreatePenProgress | ResumePenProgress | OpenClaudeProgress;

export function printProgress(progress: Progress): void {
    switch (progress.step) {
        case CreatePenStep.Cloning:
        case ResumePenStep.Cloning:
            printMessage(`cloning ${progress.repo} (${progress.branch})`);
            return;
        case ResumePenStep.BranchGone:
            printMessage(`${progress.branch} is gone from GitHub; starting from ${progress.startBranch}`);
            return;
        case InstallClaudeStep.Installing:
            printMessage(`installing ${CLAUDE_PRODUCT} ${progress.version} for pens...`);
            return;
        case InstallClaudeStep.UpdateFailed:
            printMessage(`pen: couldn't update ${CLAUDE_PRODUCT}: ${progress.problem}`);
            return;
        case BaseImageStep.Downloading:
            printMessage('downloading the base image (4 GB, only the first time)...');
            return;
        case BaseImageStep.LookingForUpdate:
            printMessage('looking for a newer base image...');
            return;
        case StartPenContainerStep.Starting:
            printMessage('starting the container...');
            return;
        case StartPenContainerStep.InstallingDotfiles:
            printMessage('installing your dotfiles...');
            return;
        case OpenClaudeStep.Opening:
            printMessage(`starting ${CLAUDE}...`);
            return;
        default:
            assertNever(progress);
    }
}
