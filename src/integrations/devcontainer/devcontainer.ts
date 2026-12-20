import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { PenError } from '../../platform/errors/index.js';
import { Program, RunError, runProgram, type ProgramOutput } from '../../platform/run-program/index.js';
import type {
    BuildImageParams,
    Mount,
    ReadRepoConfigurationParams,
    RepoConfiguration,
    RunInContainerParams,
    StartParams,
    Target,
} from './types.js';

export async function findVersion(): Promise<string | undefined> {
    try {
        const output = await runProgram({ program: Program.Devcontainer, args: ['--version'], isFailureAllowed: true });
        return output.exitCode === 0 ? output.stdout.trim() : undefined;
    } catch {
        return undefined;
    }
}

function composeEnvironment(composeProjectName: string): Record<string, string> {
    return { COMPOSE_PROJECT_NAME: composeProjectName };
}

function formatTargetArguments(target: Target): readonly string[] {
    return [
        '--workspace-folder',
        target.workspaceFolder,
        '--override-config',
        target.overrideConfigFile,
        ...Object.entries(target.idLabels).flatMap(([key, value]) => ['--id-label', `${key}=${value}`]),
    ];
}

function formatMount(mount: Mount): string {
    const external = mount.isExternal === true ? ',external=true' : '';
    return `type=${mount.kind},source=${mount.source},target=${mount.target}${external}`;
}

/** The devcontainer CLI's own naming: `vsc-<folder>-<sha256 of the path>`, cleaned up as it does. */
export function determineCliImageName(workspaceFolder: string): string {
    const name = `vsc-${basename(workspaceFolder)}-${createHash('sha256').update(workspaceFolder).digest('hex')}`;
    return name
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '')
        .replace(/(\.[._-]|_[.-]|__[._-]|-+[._])[._-]*/g, (_match, start: string) => start.slice(0, -1));
}

export async function readRepoConfiguration({
    workspaceFolder,
    composeProjectName,
}: ReadRepoConfigurationParams): Promise<RepoConfiguration> {
    let output: ProgramOutput;
    try {
        output = await runProgram({
            program: Program.Devcontainer,
            args: ['read-configuration', '--workspace-folder', workspaceFolder, '--log-format', 'json'],
            env: composeEnvironment(composeProjectName),
        });
    } catch (error) {
        if (error instanceof RunError) {
            throw new PenError({
                message: `couldn't read the repo's devcontainer config: ${error.message}`,
                hint: 'pen needs .devcontainer/devcontainer.json or .devcontainer.json at the top of the repo.',
            });
        }
        throw error;
    }
    const parsed = JSON.parse(output.stdout) as {
        configuration: Record<string, unknown> & { configFilePath?: { fsPath?: string } };
    };
    const { configFilePath, ...configuration } = parsed.configuration;
    return {
        configuration,
        configFile: configFilePath?.fsPath ?? join(workspaceFolder, '.devcontainer', 'devcontainer.json'),
    };
}

export async function buildImage({
    workspaceFolder,
    imageName,
    labels,
    composeProjectName,
    logFile,
}: BuildImageParams): Promise<void> {
    await runProgram({
        program: Program.Devcontainer,
        args: [
            'build',
            '--workspace-folder',
            workspaceFolder,
            '--image-name',
            imageName,
            ...Object.entries(labels).flatMap(([key, value]) => ['--label', `${key}=${value}`]),
            '--log-format',
            'text',
        ],
        env: composeEnvironment(composeProjectName),
        logFile,
    });
}

/** --skip-post-attach leaves out the setup commands meant for when an editor attaches. */
export async function start({ target, mounts, secretsFile, logFile }: StartParams): Promise<string> {
    const output = await runProgram({
        program: Program.Devcontainer,
        args: [
            'up',
            ...formatTargetArguments(target),
            ...mounts.flatMap((mount) => ['--mount', formatMount(mount)]),
            '--secrets-file',
            secretsFile,
            '--skip-post-attach',
            '--log-format',
            'text',
        ],
        env: composeEnvironment(target.composeProjectName),
        logFile,
    });
    const outcome = JSON.parse(output.stdout.trim().split('\n').at(-1) ?? '{}') as {
        outcome?: string;
        containerId?: string;
    };
    if (outcome.outcome !== 'success' || outcome.containerId === undefined) {
        throw new PenError({ message: "the devcontainer CLI couldn't start the container.", hint: `See ${logFile}.` });
    }
    return outcome.containerId;
}

/** Setting PATH outright would drop what the container's login environment adds. */
export function runInContainer({
    target,
    command,
    environment,
    pathFolders = [],
    isInteractive = false,
    isFailureAllowed = false,
    logFile,
}: RunInContainerParams): Promise<ProgramOutput> {
    const remoteEnvironment = Object.entries(environment).flatMap(([key, value]) => [
        '--remote-env',
        `${key}=${value}`,
    ]);
    const path = [...pathFolders, '$PATH'].join(':');
    const withPath = ['sh', '-c', `PATH="${path}"; export PATH; exec "$@"`, 'pen', ...command];
    return runProgram({
        program: Program.Devcontainer,
        args: ['exec', ...formatTargetArguments(target), ...remoteEnvironment, ...withPath],
        env: composeEnvironment(target.composeProjectName),
        isInteractive,
        isFailureAllowed,
        ...(logFile === undefined ? {} : { logFile }),
    });
}
