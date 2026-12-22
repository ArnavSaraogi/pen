import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import * as git from '../../integrations/git/index.js';
import type { ProgramOutput } from '../../platform/run-program/index.js';
import { PEN_USER } from '../base-image/index.js';
import { PROGRAMS_FOLDER_IN_PEN } from '../install-claude/index.js';
import type { DeterminePenEnvironmentParams, RunInPenParams } from './types.js';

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

export function runInPen({ target, command, ...options }: RunInPenParams): Promise<ProgramOutput> {
    return docker.runInContainer({
        containerId: target.containerId,
        workingFolder: target.workspaceFolder,
        environment: target.environment,
        command: ['sh', '-c', RUN_WITH_CLAUDE_ON_PATH, 'pen', ...command],
        ...options,
    });
}
