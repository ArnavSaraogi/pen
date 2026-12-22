import { PenError } from '../../platform/errors/index.js';
import { runWithPenLock } from '../pen-lock/index.js';
import { hasClone, readPenRecord } from '../pen-records/index.js';
import { preparePen } from '../prepare-pen/index.js';
import { openInPen, type RunningPen } from '../run-in-pen/index.js';
import type { OpenPenShellParams } from './types.js';

const SHELL_SCRIPT = [
    'shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)',
    'case "$shell" in ""|*/nologin|*/false) shell= ;; esac',
    '[ -n "$shell" ] && [ -x "$shell" ] || shell=$(command -v bash || command -v sh)',
    'exec "$shell"',
].join('\n');

function preparePenWithLock({ name, onProgress }: OpenPenShellParams): Promise<RunningPen> {
    const record = readPenRecord(name);
    if (!hasClone(record)) {
        throw new PenError({
            message: `${name} is removed.`,
            hint: `Run \`pen resume ${name}\` to bring it back.`,
        });
    }
    return preparePen({ record, onProgress });
}

export async function openPenShell(params: OpenPenShellParams): Promise<number> {
    const pen = await runWithPenLock({ name: params.name, run: () => preparePenWithLock(params) });
    return openInPen({ pen, command: ['sh', '-c', SHELL_SCRIPT] });
}
