import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import { ExitCode, PenError } from '../../platform/errors/index.js';
import { markPenUsed, penPaths } from '../pen-records/index.js';
import { HELPER_ALREADY_RUNNING, HELPER_PATH, TOOLS_BIN_FOLDER } from '../tools-volume/index.js';
import { runInPen } from '../run-in-pen/index.js';
import { OpenClaudeStep, type OpenClaudeParams } from './types.js';

export async function isClaudeRunning(containerId: string): Promise<boolean> {
    const output = await docker.runInContainer({
        containerId,
        command: [HELPER_PATH, 'status'],
        isFailureAllowed: true,
    });
    return output.exitCode === 0;
}

export async function stopClaude(containerId: string): Promise<void> {
    const output = await docker.runInContainer({ containerId, command: [HELPER_PATH, 'stop'], isFailureAllowed: true });
    if (output.exitCode !== 0) {
        throw new PenError({
            message: `couldn't stop ${claude.NAME} in the container: ${output.stderr.trim() || `exit code ${output.exitCode}`}`,
            hint: `Stop the container instead, with \`docker stop ${containerId.slice(0, 12)}\`.`,
        });
    }
}

/** Docker doesn't stop a process in the container when its client goes away. */
export async function openClaude({ started, chatMode, signal, onProgress }: OpenClaudeParams): Promise<number> {
    const { record, containerId, workspaceFolder } = started;
    let mode = chatMode;
    if (
        mode !== claude.ChatMode.New &&
        !claude.hasChat({ claudeFolder: penPaths(record.name).claudeFolder, workspaceFolder })
    ) {
        mode = claude.ChatMode.New;
    }
    if (signal.aborted) return ExitCode.Interrupted;
    onProgress({ step: OpenClaudeStep.Opening });
    markPenUsed(record);

    let stopping: Promise<void> | undefined;
    const stopOnAbort = (): void => {
        stopping = stopClaude(containerId).catch(() => undefined);
    };
    signal.addEventListener('abort', stopOnAbort, { once: true });
    try {
        const { exitCode } = await runInPen({
            target: started,
            command: [HELPER_PATH, 'run', `${TOOLS_BIN_FOLDER}/${claude.PROGRAM}`, ...claude.formatArguments(mode)],
            isInteractive: true,
            isFailureAllowed: true,
        });
        if (stopping !== undefined) {
            await stopping;
            return ExitCode.Interrupted;
        }
        if (exitCode === HELPER_ALREADY_RUNNING) {
            throw new PenError({
                message: `${claude.NAME} is already open for ${record.name} in another terminal.`,
                hint: `Switch to that terminal. To stop ${claude.NAME} from here instead, run \`pen stop ${record.name} --force\`.`,
            });
        }
        return exitCode;
    } finally {
        signal.removeEventListener('abort', stopOnAbort);
        markPenUsed(record);
    }
}
