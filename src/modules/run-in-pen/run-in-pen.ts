import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import * as git from '../../integrations/git/index.js';
import type { ProgramOutput } from '../../platform/run-program/index.js';
import { PEN_USER } from '../base-image/index.js';
import { markPenUsed } from '../pen-records/index.js';
import { PROGRAMS_FOLDER_IN_PEN } from '../install-claude/index.js';
import type { DeterminePenEnvironmentParams, OpenInPenParams, RunInPenParams } from './types.js';

const RUN_WITH_CLAUDE_ON_PATH = `PATH="${PROGRAMS_FOLDER_IN_PEN}:$PATH"; export PATH; exec "$@"`;

export async function determinePenEnvironment({
    secrets,
    hasDotfiles,
}: DeterminePenEnvironmentParams): Promise<Readonly<Record<string, string>>> {
    const identity = hasDotfiles ? undefined : await git.findHostIdentity();
    const identitySettings =
        identity === undefined
            ? []
            : [
                  { key: 'user.name', value: identity.name },
                  { key: 'user.email', value: identity.email },
              ];
    return {
        ...secrets,
        ...git.credentialEnvironment({ token: undefined, extraSettings: identitySettings }),
        ...claude.environment(PEN_USER.home),
    };
}

export function runInPen({ pen, command, ...options }: RunInPenParams): Promise<ProgramOutput> {
    return docker.runInContainer({
        containerId: pen.containerId,
        workingFolder: pen.workspaceFolder,
        environment: pen.environment,
        command: ['sh', '-c', RUN_WITH_CLAUDE_ON_PATH, 'pen', ...command],
        ...options,
    });
}

/** Gives the command this terminal, and returns its exit code. */
export async function openInPen({ pen, command }: OpenInPenParams): Promise<number> {
    markPenUsed(pen.name);
    try {
        const { exitCode } = await runInPen({ pen, command, isInteractive: true, isFailureAllowed: true });
        return exitCode;
    } finally {
        markPenUsed(pen.name);
    }
}
