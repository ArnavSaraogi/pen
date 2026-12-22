import type { RunningPen } from '../run-in-pen/index.js';

export interface Dotfiles {
    readonly path: string;
    readonly install: string;
}

export interface InstallDotfilesParams {
    readonly dotfiles: Dotfiles;
    readonly pen: RunningPen;
    readonly logFile: string;
    readonly signal?: AbortSignal | undefined;
}
