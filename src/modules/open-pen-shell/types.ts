import type { ToolsVolumeProgress } from '../tools-volume/index.js';
import type { StartPenContainerProgress } from '../start-pen-container/index.js';

export type OpenPenShellProgress = ToolsVolumeProgress | StartPenContainerProgress;

export interface OpenPenShellParams {
    readonly name: string;
    readonly onProgress: (progress: OpenPenShellProgress) => void;
}
