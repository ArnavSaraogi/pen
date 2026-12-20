import * as claude from '../../integrations/claude/index.js';
import * as devcontainer from '../../integrations/devcontainer/index.js';
import * as git from '../../integrations/git/index.js';
import type { ProgramOutput } from '../../platform/run-program/index.js';
import { generatedConfigFile } from '../generated-config/index.js';
import { composeProjectName, mainContainerLabels } from '../pen-docker-objects/index.js';
import { cloneFolder } from '../pen-records/index.js';
import { TOOLS_BIN_FOLDER } from '../tools-volume/index.js';
import type { DeterminePenEnvironmentParams, PenReference, RunInPenParams } from './types.js';

export function penDevcontainerTarget(pen: PenReference): devcontainer.Target {
    return {
        workspaceFolder: cloneFolder(pen),
        overrideConfigFile: generatedConfigFile(pen.name),
        idLabels: mainContainerLabels(pen.name),
        composeProjectName: composeProjectName(pen.name),
    };
}

export async function determinePenEnvironment({
    secrets,
    home,
    dotfiles,
}: DeterminePenEnvironmentParams): Promise<Readonly<Record<string, string>>> {
    const identity = dotfiles === undefined ? await git.findHostIdentity() : undefined;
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
        ...claude.environment(home),
    };
}

export function runInPen({
    pen,
    environment,
    command,
    isInteractive,
    isFailureAllowed,
    logFile,
}: RunInPenParams): Promise<ProgramOutput> {
    return devcontainer.runInContainer({
        target: penDevcontainerTarget(pen),
        command,
        environment,
        pathFolders: [TOOLS_BIN_FOLDER],
        ...(isInteractive === undefined ? {} : { isInteractive }),
        ...(isFailureAllowed === undefined ? {} : { isFailureAllowed }),
        ...(logFile === undefined ? {} : { logFile }),
    });
}
