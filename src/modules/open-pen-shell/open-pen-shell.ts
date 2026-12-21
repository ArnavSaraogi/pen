import { PenError } from '../../platform/errors/index.js';
import { readConfig } from '../config/index.js';
import { findMainContainer, isContainerRunning } from '../pen-docker-objects/index.js';
import { hasClone, markPenUsed, readPenRecord } from '../pen-records/index.js';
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
    const record = readPenRecord(name);
    if (!hasClone(record)) {
        throw new PenError({
            message: `${name} is removed, so there's no container to open a shell in.`,
            hint: `Run \`pen resume ${name}\` first: it clones the repo again and rebuilds the container.`,
        });
    }
    const config = readConfig();
    const secrets = readSecrets();
    const container = await findMainContainer(name);
    if (container === undefined || !isContainerRunning(container)) {
        await installMissingTools({ githubToken: findGitHubToken(secrets), onProgress });
    }
    const started = await startPenContainer({ record, config, secrets, onProgress });

    markPenUsed(started.record);
    try {
        const output = await runInPen({
            pen: started.record,
            environment: started.environment,
            command: ['sh', '-c', SHELL_SCRIPT],
            isInteractive: true,
            isFailureAllowed: true,
        });
        return output.exitCode;
    } finally {
        markPenUsed(started.record);
    }
}
