import { CreatePenStep, type CreatePenProgress } from '../../modules/create-pen/index.js';
import { CLAUDE, OpenClaudeStep, type OpenClaudeProgress } from '../../modules/claude-in-pen/index.js';
import { ToolsVolumeStep, TOOL_NAMES } from '../../modules/tools-volume/index.js';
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
        case ToolsVolumeStep.Installing: {
            const tools = progress.tools.map(({ tool, version }) => `${TOOL_NAMES[tool]} ${version}`);
            printMessage(`installing ${tools.join(' and ')} for pens...`);
            return;
        }
        case ToolsVolumeStep.UpdateFailed:
            printMessage(`pen: couldn't update ${Object.values(TOOL_NAMES).join(' and ')}: ${progress.problem}`);
            return;
        case StartPenContainerStep.DownloadingImage:
            printMessage('downloading the base image (4 GB, only the first time)...');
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
