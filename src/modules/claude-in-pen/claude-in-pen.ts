import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import { ExitCode, PenError } from '../../platform/errors/index.js';
import { penPaths } from '../pen-records/index.js';
import { openInPen } from '../run-in-pen/index.js';
import { HELPER_ALREADY_RUNNING, helperCommand } from './helper-script.js';
import { OpenClaudeStep, type OpenClaudeParams } from './types.js';

export class ClaudeAlreadyOpenError extends PenError {
    constructor(name: string) {
        super({
            message: `${claude.NAME} is already open for ${name} in another terminal.`,
            hint: `Switch to that terminal. To stop ${claude.NAME} from here instead, run \`pen stop ${name} --force\`.`,
        });
        this.name = 'ClaudeAlreadyOpenError';
    }
}

export async function isClaudeRunning(containerId: string): Promise<boolean> {
    const output = await docker.runInContainer({
        containerId,
        command: helperCommand(['status']),
        isFailureAllowed: true,
    });
    return output.exitCode === 0;
}

export async function stopClaude(containerId: string): Promise<void> {
    const output = await docker.runInContainer({
        containerId,
        command: helperCommand(['stop']),
        isFailureAllowed: true,
    });
    if (output.exitCode !== 0) {
        throw new PenError({
            message: `couldn't stop ${claude.NAME} in the container: ${output.stderr.trim() || `exit code ${output.exitCode}`}`,
            hint: `Stop the container instead, with \`docker stop ${containerId.slice(0, 12)}\`.`,
        });
    }
}

/** Docker doesn't stop a process in the container when its client goes away. */
export async function openClaude({ pen, chatMode, signal, onProgress }: OpenClaudeParams): Promise<number> {
    const { name, containerId, workspaceFolder } = pen;
    const hasChat = claude.hasChat({ claudeFolder: penPaths(name).claudeFolder, workspaceFolder });
    if (signal.aborted) return ExitCode.Interrupted;
    onProgress({ step: OpenClaudeStep.Opening });

    let stopping: Promise<void> | undefined;
    const stopOnAbort = (): void => {
        stopping = stopClaude(containerId).catch(() => undefined);
    };
    signal.addEventListener('abort', stopOnAbort, { once: true });
    try {
        const claudeArguments = claude.formatArguments(hasChat ? chatMode : claude.ChatMode.New);
        const exitCode = await openInPen({ pen, command: helperCommand(['run', claude.PROGRAM, ...claudeArguments]) });
        if (stopping !== undefined) {
            await stopping;
            return ExitCode.Interrupted;
        }
        if (exitCode === HELPER_ALREADY_RUNNING) {
            throw new ClaudeAlreadyOpenError(name);
        }
        return exitCode;
    } finally {
        signal.removeEventListener('abort', stopOnAbort);
    }
}
