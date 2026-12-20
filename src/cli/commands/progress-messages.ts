import { ToolsVolumeStep, TOOL_NAMES, type ToolsVolumeProgress } from '../../modules/tools-volume/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { printMessage } from '../terminal/index.js';

export type Progress = ToolsVolumeProgress;

export function printProgress(progress: Progress): void {
    switch (progress.step) {
        case ToolsVolumeStep.Installing: {
            const tools = progress.tools.map(({ tool, version }) => `${TOOL_NAMES[tool]} ${version}`);
            printMessage(`installing ${tools.join(' and ')} for pens...`);
            return;
        }
        case ToolsVolumeStep.UpdateFailed:
            printMessage(`pen: couldn't update the tools pens use, so pens keep the current ones: ${progress.problem}`);
            return;
        default:
            assertNever(progress);
    }
}
