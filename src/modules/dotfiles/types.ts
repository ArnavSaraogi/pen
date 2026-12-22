import type { PenTarget } from '../run-in-pen/index.js';

export interface Dotfiles {
    readonly path: string;
    /** A script in the folder, or a command to run there. */
    readonly install: string;
}

export interface InstallDotfilesParams {
    readonly dotfiles: Dotfiles;
    readonly target: PenTarget;
    readonly logFile: string;
    readonly signal?: AbortSignal | undefined;
}
