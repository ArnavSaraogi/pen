import { PenError } from '../../platform/errors/index.js';
import { Program, runProgram, type ProgramOutput } from '../../platform/run-program/index.js';
import { findEnumMember } from '../../platform/enums/index.js';
import {
    Access,
    ContainerState,
    type Container,
    type CopyFolderIntoContainerParams,
    type Labels,
    type Mount,
    type NameImageParams,
    type RunContainerParams,
    type RunHelperContainerParams,
    type RunInContainerParams,
    type StartContainerParams,
    type Status,
} from './types.js';

async function runDockerForCheck(args: readonly string[]): Promise<ProgramOutput | undefined> {
    try {
        return await runProgram({ program: Program.Docker, args, isFailureAllowed: true });
    } catch (error) {
        if (error instanceof PenError) return undefined;
        throw error;
    }
}

export async function readStatus(): Promise<Status> {
    const server = await runDockerForCheck(['version', '--format', '{{.Server.Version}}']);
    if (!server) return { access: Access.NotInstalled };
    if (server.exitCode !== 0) {
        const error = server.stderr.toLowerCase();
        if (error.includes('permission denied')) return { access: Access.NeedsSudo };
        if (error.includes('cannot connect')) return { access: Access.NotRunning };
        return { access: Access.Broken, error: server.stderr.trim() };
    }
    return { access: Access.Working, version: server.stdout.trim() };
}

function formatLabelArguments(labels: Labels): readonly string[] {
    return Object.entries(labels).flatMap(([key, value]) => ['--label', `${key}=${value}`]);
}

function formatMountArgument(mount: Mount): string {
    const access = mount.isReadOnly === true ? ',readonly' : '';
    return `type=bind,source=${mount.source},target=${mount.target}${access}`;
}

/** Runs a script in a new container, and returns what it prints. */
export async function runHelperContainer({
    image,
    user,
    labels,
    mounts,
    script,
}: RunHelperContainerParams): Promise<string> {
    const output = await runProgram({
        program: Program.Docker,
        args: [
            'run',
            '--rm',
            '--user',
            user,
            ...formatLabelArguments(labels),
            ...mounts.flatMap((mount) => ['--mount', formatMountArgument(mount)]),
            image,
            'bash',
            '-c',
            `set -euo pipefail\n${script}`,
        ],
    });
    return output.stdout;
}

export async function listContainers(labelKey: string): Promise<readonly Container[]> {
    const format = ['{{.ID}}', '{{.State}}', `{{.Label ${JSON.stringify(labelKey)}}}`].join('\t');
    const output = await runProgram({
        program: Program.Docker,
        args: ['ps', '--all', '--no-trunc', '--filter', `label=${labelKey}`, '--format', format],
    });
    return output.stdout
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => {
            const [id = '', state = '', labelValue = ''] = line.split('\t');
            return { id, state: findEnumMember({ enumObject: ContainerState, value: state }), labelValue };
        });
}

export async function findImageId(image: string): Promise<string | undefined> {
    const output = await runProgram({
        program: Program.Docker,
        args: ['images', '--quiet', '--no-trunc', image],
    });
    const [id = ''] = output.stdout.split('\n');
    return id === '' ? undefined : id;
}

export async function listImageNames(repository: string): Promise<readonly string[]> {
    const output = await runProgram({
        program: Program.Docker,
        args: ['images', '--format', '{{.Repository}}:{{.Tag}}', repository],
    });
    return output.stdout.split('\n').filter((line) => line !== '');
}

export async function nameImage({ image, name }: NameImageParams): Promise<void> {
    await runProgram({ program: Program.Docker, args: ['tag', image, name] });
}

/** Without --force, Docker refuses while a container uses the image, also a stopped one. */
export async function deleteImageIfUnused(image: string): Promise<boolean> {
    const output = await runProgram({ program: Program.Docker, args: ['rmi', image], isFailureAllowed: true });
    return output.exitCode === 0;
}

/** Docker draws its download progress only when it has the terminal. */
export async function pullImage(image: string): Promise<void> {
    await runProgram({ program: Program.Docker, args: ['pull', image], isInteractive: true });
}

export async function runContainer({
    name,
    image,
    user,
    labels,
    mounts,
    logFile,
}: RunContainerParams): Promise<string> {
    const output = await runProgram({
        program: Program.Docker,
        args: [
            'run',
            '--detach',
            '--init',
            '--name',
            name,
            '--user',
            user,
            ...formatLabelArguments(labels),
            ...mounts.flatMap((mount) => ['--mount', formatMountArgument(mount)]),
            image,
            'sleep',
            'infinity',
        ],
        logFile,
    });
    return output.stdout.trim();
}

export async function startContainer({ containerId, logFile }: StartContainerParams): Promise<void> {
    await runProgram({ program: Program.Docker, args: ['start', containerId], logFile });
}

/** `/.` copies what is in the folder, and `--archive` keeps the files' owner and permissions. */
export async function copyFolderIntoContainer({
    containerId,
    folder,
    folderInContainer,
    logFile,
}: CopyFolderIntoContainerParams): Promise<void> {
    await runProgram({
        program: Program.Docker,
        args: ['cp', '--archive', `${folder}/.`, `${containerId}:${folderInContainer}`],
        logFile,
    });
}

/** Docker's own default for TERM has only 8 colors. */
function listTerminalArguments(): readonly string[] {
    if (!process.stdin.isTTY) return ['--interactive'];
    return ['--interactive', '--tty', '--env', 'TERM=xterm-256color', '--env', 'COLORTERM'];
}

/** An `--env` with only a name takes its value from Docker's environment, which keeps tokens off the command line. */
export function runInContainer({
    containerId,
    command,
    environment = {},
    workingFolder,
    isInteractive = false,
    ...options
}: RunInContainerParams): Promise<ProgramOutput> {
    return runProgram({
        program: Program.Docker,
        args: [
            'exec',
            ...(isInteractive ? listTerminalArguments() : []),
            ...Object.keys(environment).flatMap((name) => ['--env', name]),
            ...(workingFolder === undefined ? [] : ['--workdir', workingFolder]),
            containerId,
            ...command,
        ],
        env: environment,
        isInteractive,
        ...options,
    });
}

export async function stopContainer(id: string): Promise<void> {
    await runProgram({ program: Program.Docker, args: ['stop', '--timeout', '5', id] });
}

export async function deleteContainer(id: string): Promise<void> {
    await runProgram({ program: Program.Docker, args: ['rm', '--force', '--volumes', id] });
}
