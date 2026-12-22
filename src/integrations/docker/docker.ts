import { PenError } from '../../platform/errors/index.js';
import { Program, runProgram, type ProgramOutput } from '../../platform/run-program/index.js';
import { findEnumMember } from '../../platform/enums/index.js';
import {
    Access,
    ContainerState,
    type Container,
    type CopyFolderIntoContainerParams,
    type CreateVolumeParams,
    type Labels,
    type Mount,
    type RunContainerParams,
    type RunHelperContainerParams,
    type RunInContainerParams,
    type StartContainerParams,
    type Status,
} from './types.js';

/** Small, with the curl and bash that helper scripts need. */
export const HELPER_IMAGE = 'buildpack-deps:bookworm-curl';

const DOCKER_HINT = 'Run `pen doctor` to check Docker.';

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
    return `type=${mount.kind},source=${mount.source},target=${mount.target}`;
}

function parseLabels(json: string): Labels {
    const parsed: unknown = JSON.parse(json);
    if (parsed === null || typeof parsed !== 'object') return {};
    return Object.fromEntries(
        Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
}

export async function findVolumeLabels(name: string): Promise<Labels | undefined> {
    const output = await runProgram({
        program: Program.Docker,
        args: ['volume', 'inspect', '--format', '{{json .Labels}}', name],
        isFailureAllowed: true,
    });
    if (output.exitCode !== 0) {
        if (/no such volume/i.test(output.stderr)) return undefined;
        throw new PenError({
            message: `couldn't inspect the Docker volume ${name}: ${output.stderr.trim()}`,
            hint: DOCKER_HINT,
        });
    }
    return parseLabels(output.stdout);
}

export async function createVolume({ name, labels }: CreateVolumeParams): Promise<void> {
    await runProgram({ program: Program.Docker, args: ['volume', 'create', ...formatLabelArguments(labels), name] });
}

export async function runHelperContainer({ labels, mounts, script, input }: RunHelperContainerParams): Promise<string> {
    const output = await runProgram({
        program: Program.Docker,
        args: [
            'run',
            '--rm',
            '-i',
            ...formatLabelArguments(labels),
            ...mounts.flatMap((mount) => ['--mount', formatMountArgument(mount)]),
            HELPER_IMAGE,
            'bash',
            '-c',
            `set -euo pipefail\n${script}`,
        ],
        ...(input === undefined ? {} : { input }),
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

export async function hasImage(image: string): Promise<boolean> {
    const output = await runProgram({ program: Program.Docker, args: ['images', '--quiet', image] });
    return output.stdout.trim() !== '';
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
