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
            printMessage(
                `${progress.branch} isn't on GitHub anymore (merged and deleted, perhaps), so ${progress.name} starts again from ${progress.startBranch}.`,
            );
            return;
        case ToolsVolumeStep.Installing: {
            const tools = progress.tools.map(({ tool, version }) => `${TOOL_NAMES[tool]} ${version}`);
            printMessage(`installing ${tools.join(' and ')} for pens...`);
            return;
        }
        case ToolsVolumeStep.UpdateFailed:
            printMessage(`pen: couldn't update the tools pens use, so pens keep the current ones: ${progress.problem}`);
            return;
        case StartPenContainerStep.Building:
            printMessage('building the container (a few minutes the first time for a repo, usually seconds after)');
            return;
        case StartPenContainerStep.Starting:
            printMessage('starting the container...');
            return;
        case StartPenContainerStep.InstallingDotfiles:
            printMessage('installing your dotfiles...');
            return;
        case OpenClaudeStep.NoChatYet:
            printMessage(`no chats in ${progress.name} yet, so ${CLAUDE} starts a new one.`);
            return;
        case OpenClaudeStep.Opening:
            printMessage(`starting ${CLAUDE}...`);
            return;
        default:
            assertNever(progress);
    }
}
