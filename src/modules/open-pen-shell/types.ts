import type { InstallClaudeProgress } from '../install-claude/index.js';
import type { StartPenContainerProgress } from '../start-pen-container/index.js';

export type OpenPenShellProgress = InstallClaudeProgress | StartPenContainerProgress;

export interface OpenPenShellParams {
    readonly name: string;
    readonly onProgress: (progress: OpenPenShellProgress) => void;
}
