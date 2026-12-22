import { PenError } from '../../platform/errors/index.js';
import { readConfig } from '../config/index.js';
import { runWithPenLock } from '../pen-lock/index.js';
import { markPenUsed, readPenRecord } from '../pen-records/index.js';
import { PenState, readPenStatus } from '../pen-status/index.js';
import { installMissingTools } from '../tools-volume/index.js';
import { runInPen } from '../run-in-pen/index.js';
import { findGitHubToken, readSecrets } from '../secrets/index.js';
import { startPenContainer } from '../start-pen-container/index.js';
import type { OpenPenShellParams } from './types.js';

const SHELL_SCRIPT = [
    'shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)',
    'case "$shell" in ""|*/nologin|*/false) shell= ;; esac',
    '[ -n "$shell" ] && [ -x "$shell" ] || shell=$(command -v bash || command -v sh)',
    'exec "$shell"',
].join('\n');

export async function openPenShell({ name, onProgress }: OpenPenShellParams): Promise<number> {
    const started = await runWithPenLock({
        name,
        run: async () => {
            const record = readPenRecord(name);
            const { state } = await readPenStatus(record);
            if (state === PenState.Removed) {
                throw new PenError({
                    message: `${name} is removed.`,
                    hint: `Run \`pen resume ${name}\` to bring it back.`,
                });
            }
            const secrets = readSecrets();
            if (state === PenState.Stopped) {
                await installMissingTools({ githubToken: findGitHubToken(secrets), onProgress });
            }
            return startPenContainer({ record, config: readConfig(), secrets, onProgress });
        },
    });

    markPenUsed(name);
    try {
        const output = await runInPen({
            target: started,
            command: ['sh', '-c', SHELL_SCRIPT],
            isInteractive: true,
            isFailureAllowed: true,
        });
        return output.exitCode;
    } finally {
        markPenUsed(name);
    }
}
