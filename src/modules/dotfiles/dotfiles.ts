import { accessSync, constants, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { expandHome } from '../../platform/paths/index.js';
import { PEN_USER } from '../base-image/index.js';
import type { Config } from '../config/index.js';
import { runInPen } from '../run-in-pen/index.js';
import type { Dotfiles, InstallDotfilesParams } from './types.js';

const DEFAULT_INSTALL = 'install.sh';
const FOLDER_IN_PEN = `${PEN_USER.home}/dotfiles`;
/** Like `scripts/install.sh`, but not `/bin/sh` or `~/dotfiles/install.sh`. */
const RELATIVE_PATH = /^[\w.-]+(\/[\w.-]+)+$/;

export function findDotfiles(config: Config): Dotfiles | undefined {
    const path = config.dotfiles?.path;
    if (path === undefined) return undefined;
    return { path: expandHome(path), install: config.dotfiles?.install?.trim() ?? DEFAULT_INSTALL };
}

function isFile(path: string): boolean {
    return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

function isExecutable(path: string): boolean {
    try {
        accessSync(path, constants.X_OK);
        return true;
    } catch {
        return false;
    }
}

/** Returns nothing when `install` is a command, like `make install`. */
function findInstallScript({ path, install }: Dotfiles): string | undefined {
    const [first = ''] = install.split(/\s+/);
    const isScript = first === DEFAULT_INSTALL || RELATIVE_PATH.test(first) || isFile(join(path, first));
    return isScript ? first : undefined;
}

export function formatInstallCommand(dotfiles: Dotfiles): string {
    const script = findInstallScript(dotfiles);
    const needsFolder = script !== undefined && !script.includes('/');
    return needsFolder ? `./${dotfiles.install}` : dotfiles.install;
}

export function findDotfilesFolderProblem(folder: string): string | undefined {
    const path = expandHome(folder);
    if (!isAbsolute(path)) return 'Give the full path, or one starting with ~/.';
    const stats = statSync(path, { throwIfNoEntry: false });
    if (stats === undefined) return `${folder} doesn't exist.`;
    return stats.isDirectory() ? undefined : `${folder} isn't a folder.`;
}

export function checkDotfiles(dotfiles: Dotfiles): void {
    const folderProblem = findDotfilesFolderProblem(dotfiles.path);
    if (folderProblem !== undefined) {
        throw new PenError({
            message: `dotfiles: ${folderProblem}`,
            hint: 'Run `pen setup` to choose another folder.',
        });
    }
    const script = findInstallScript(dotfiles);
    if (script === undefined) return;
    const scriptPath = join(dotfiles.path, script);
    if (!isFile(scriptPath)) {
        throw new PenError({
            message: `dotfiles: ${scriptPath} doesn't exist.`,
            hint: 'Add an install script there, or set "dotfiles.install" in config.json.',
        });
    }
    if (!isExecutable(scriptPath)) {
        throw new PenError({
            message: `dotfiles: ${scriptPath} isn't executable.`,
            hint: `Run \`chmod +x ${scriptPath}\`.`,
        });
    }
}

/** Copies the folder into the container, and runs the install script there. */
export async function installDotfiles({ dotfiles, target, logFile, signal }: InstallDotfilesParams): Promise<void> {
    await docker.copyFolderIntoContainer({
        containerId: target.containerId,
        folder: dotfiles.path,
        folderInContainer: FOLDER_IN_PEN,
        logFile,
    });
    signal?.throwIfAborted();
    await runInPen({
        target,
        command: ['sh', '-c', `cd ${FOLDER_IN_PEN} && ${formatInstallCommand(dotfiles)}`],
        logFile,
    });
    // `docker exec` exits with 0 when Ctrl-C interrupts it.
    signal?.throwIfAborted();
}
