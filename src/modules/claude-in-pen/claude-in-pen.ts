import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import { ExitCode, PenError } from '../../platform/errors/index.js';
import { markPenUsed, penPaths } from '../pen-records/index.js';
import { HELPER_ALREADY_RUNNING, HELPER_PATH, TOOLS_BIN_FOLDER } from '../tools-volume/index.js';
import { runInPen } from '../run-in-pen/index.js';
import { OpenClaudeStep, type OpenClaudeParams } from './types.js';

export async function isClaudeRunning(containerId: string): Promise<boolean> {
    const output = await docker.runInContainer({ containerId, command: [HELPER_PATH, 'status'] });
    return output.exitCode === 0;
}

export async function stopClaude(containerId: string): Promise<void> {
    const output = await docker.runInContainer({ containerId, command: [HELPER_PATH, 'stop'] });
    if (output.exitCode !== 0) {
        throw new PenError({
            message: `couldn't stop ${claude.NAME} in the container: ${output.stderr.trim() || `exit code ${output.exitCode}`}`,
            hint: `Stop the container instead, with \`docker stop ${containerId.slice(0, 12)}\`.`,
        });
    }
}

/** Docker doesn't stop a process in the container when its client goes away. */
export async function openClaude({ started, chatMode, signal, onProgress }: OpenClaudeParams): Promise<number> {
    const { record, containerId, workspaceFolder, environment } = started;
    let mode = chatMode;
    if (
        mode !== claude.ChatMode.New &&
        !claude.hasChat({ claudeFolder: penPaths(record.name).claudeFolder, workspaceFolder })
    ) {
        onProgress({ step: OpenClaudeStep.NoChatYet, name: record.name });
        mode = claude.ChatMode.New;
    }
    onProgress({ step: OpenClaudeStep.Opening });
    markPenUsed(record);

    let stopped: Promise<number> | undefined;
    let onAbort: (() => void) | undefined;
    const stopOnAbort = new Promise<number>((resolve) => {
        onAbort = (): void => {
            stopped ??= stopClaude(containerId).then(
                () => ExitCode.Interrupted,
                () => ExitCode.Interrupted,
            );
            resolve(stopped);
        };
    });
    if (onAbort !== undefined) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
        const claudeExit = runInPen({
            pen: record,
            environment,
            command: [HELPER_PATH, 'run', `${TOOLS_BIN_FOLDER}/${claude.PROGRAM}`, ...claude.formatArguments(mode)],
            isInteractive: true,
            isFailureAllowed: true,
        }).then((output) => output.exitCode);
        // The devcontainer exec can linger after Claude stops.
        claudeExit.catch(() => undefined);
        const exitCode = await Promise.race([claudeExit, stopOnAbort]);
        if (exitCode === HELPER_ALREADY_RUNNING && stopped === undefined) {
            throw new PenError({
                message: `${claude.NAME} is already open for ${record.name} in another terminal.`,
                hint: `Switch to that terminal. To stop ${claude.NAME} from here instead, run \`pen stop ${record.name} --force\`.`,
            });
        }
        return exitCode;
    } finally {
        if (onAbort !== undefined) signal.removeEventListener('abort', onAbort);
        markPenUsed(record);
    }
}
