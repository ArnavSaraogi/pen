import { PenError } from '../../platform/errors/index.js';
import { Program, runProgram, type ProgramOutput } from '../../platform/run-program/index.js';
import { findEnumMember } from '../../platform/enums/index.js';
import {
    Access,
    ContainerState,
    InspectedKind,
    type AddImageLabelsParams,
    type Container,
    type ContainerDetails,
    type ContainerMount,
    type CreateVolumeParams,
    type DeleteImageParams,
    type ImageDetails,
    type Labels,
    type ListContainersParams,
    type Mount,
    type ReadComposeModelParams,
    type RunContainerParams,
    type RunHelperContainerParams,
    type RunInContainerParams,
    type RunScriptInImageParams,
    type StartContainerParams,
    type Versions,
} from './types.js';

/** Small, with the curl and bash that helper scripts need. */
export const HELPER_IMAGE = 'buildpack-deps:bookworm-curl';

const DOCKER_HINT = 'Run `pen doctor` to check Docker.';

function versionIn(text: string): string | undefined {
    return /(\d+\.\d+(?:\.\d+)?)/.exec(text)?.[1];
}

async function runDockerForCheck(args: readonly string[]): Promise<ProgramOutput | undefined> {
    try {
        return await runProgram({ program: Program.Docker, args, isFailureAllowed: true });
    } catch (error) {
        if (error instanceof PenError) return undefined;
        throw error;
    }
}

export async function readVersions(): Promise<Versions> {
    const server = await runDockerForCheck(['version', '--format', '{{.Server.Version}}']);
    if (!server) return { access: Access.NotInstalled };
    if (server.exitCode !== 0) {
        const error = server.stderr.toLowerCase();
        if (error.includes('permission denied')) return { access: Access.NeedsSudo };
        if (error.includes('cannot connect')) return { access: Access.NotRunning };
        return { access: Access.Broken, error: server.stderr.trim() };
    }
    const [buildx, compose] = await Promise.all([
        runDockerForCheck(['buildx', 'version']),
        runDockerForCheck(['compose', 'version', '--short']),
    ]);
    return {
        access: Access.Working,
        server: server.stdout.trim(),
        buildx: buildx?.exitCode === 0 ? versionIn(buildx.stdout) : undefined,
        compose: compose?.exitCode === 0 ? versionIn(compose.stdout) : undefined,
    };
}

export function formatLabelArguments(labels: Labels): readonly string[] {
    return Object.entries(labels).flatMap(([key, value]) => ['--label', `${key}=${value}`]);
}

function formatMountArgument(mount: Mount): string {
    return `type=${mount.kind},source=${mount.source},target=${mount.target}`;
}

function parseLabels(json: string): Labels {
    return checkLabels(JSON.parse(json));
}

function checkLabels(parsed: unknown): Labels {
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

function formatLabelFilters(labels: Labels): readonly string[] {
    return Object.entries(labels).flatMap(([key, value]) => ['--filter', `label=${key}=${value}`]);
}

function splitLines(text: string): readonly string[] {
    return text.split('\n').filter((line) => line !== '');
}

export async function listContainers({ withLabels, labelKeys }: ListContainersParams): Promise<readonly Container[]> {
    const format = [
        '{{.ID}}',
        '{{.Names}}',
        '{{.State}}',
        ...labelKeys.map((key) => `{{.Label ${JSON.stringify(key)}}}`),
    ];
    const output = await runProgram({
        program: Program.Docker,
        args: ['ps', '--all', '--no-trunc', ...formatLabelFilters(withLabels), '--format', format.join('\t')],
    });
    return splitLines(output.stdout).map((line) => {
        const [id = '', name = '', state = '', ...values] = line.split('\t');
        return {
            id,
            name,
            state: findEnumMember({ enumObject: ContainerState, value: state }),
            labels: Object.fromEntries(labelKeys.map((key, index) => [key, values[index] ?? ''])),
        };
    });
}

export async function readComposeModel({ projectName, files, folder }: ReadComposeModelParams): Promise<unknown> {
    const output = await runProgram({
        program: Program.Docker,
        args: [
            'compose',
            '--project-name',
            projectName,
            ...files.flatMap((file) => ['-f', file]),
            'config',
            '--format',
            'json',
            '--no-interpolate',
        ],
        cwd: folder,
    });
    return JSON.parse(output.stdout) as unknown;
}

async function findInspection({
    kind,
    ref,
}: {
    kind: 'image' | 'container';
    ref: string;
}): Promise<Record<string, unknown> | undefined> {
    const output = await runProgram({ program: Program.Docker, args: [kind, 'inspect', ref], isFailureAllowed: true });
    if (output.exitCode !== 0) {
        if (/no such/i.test(output.stderr)) return undefined;
        throw new PenError({
            message: `couldn't inspect the Docker ${kind} ${ref}: ${output.stderr.trim()}`,
            hint: DOCKER_HINT,
        });
    }
    const [inspection] = JSON.parse(output.stdout) as Record<string, unknown>[];
    return inspection;
}

function readConfigSection(inspection: Record<string, unknown>): { labels: Labels; user: string } {
    const config = (inspection.Config ?? {}) as { Labels?: unknown; User?: unknown };
    return { labels: checkLabels(config.Labels), user: typeof config.User === 'string' ? config.User : '' };
}

export async function findImageDetails(ref: string): Promise<ImageDetails | undefined> {
    const inspection = await findInspection({ kind: InspectedKind.Image, ref });
    return inspection === undefined ? undefined : readConfigSection(inspection);
}

export async function findContainerDetails(id: string): Promise<ContainerDetails | undefined> {
    const inspection = await findInspection({ kind: InspectedKind.Container, ref: id });
    if (inspection === undefined) return undefined;
    const mounts: ContainerMount[] = [];
    for (const mount of (inspection.Mounts ?? []) as { Name?: unknown; Source?: unknown; Destination?: unknown }[]) {
        const source = typeof mount.Name === 'string' && mount.Name !== '' ? mount.Name : mount.Source;
        if (typeof source === 'string' && typeof mount.Destination === 'string') {
            mounts.push({ source, destination: mount.Destination });
        }
    }
    return {
        ...readConfigSection(inspection),
        mounts,
        imageId: typeof inspection.Image === 'string' ? inspection.Image : '',
    };
}

export async function addImageLabels({ image, labels, logFile }: AddImageLabelsParams): Promise<void> {
    await runProgram({
        program: Program.Docker,
        args: ['build', ...formatLabelArguments(labels), '--tag', image, '-'],
        input: `FROM ${image}\n`,
        logFile,
    });
}

export async function deleteImage({ image, logFile }: DeleteImageParams): Promise<void> {
    await runProgram({ program: Program.Docker, args: ['image', 'rm', image], logFile });
}

export async function runScriptInImage({ image, labels, script, args }: RunScriptInImageParams): Promise<string> {
    const output = await runProgram({
        program: Program.Docker,
        args: [
            'run',
            '--rm',
            ...formatLabelArguments(labels),
            '--entrypoint',
            'sh',
            image,
            '-c',
            script,
            'sh',
            ...args,
        ],
    });
    return output.stdout;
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

async function listObjectIds({
    listCommand,
    labels,
}: {
    listCommand: readonly string[];
    labels: Labels;
}): Promise<readonly string[]> {
    const output = await runProgram({ program: Program.Docker, args: [...listCommand, ...formatLabelFilters(labels)] });
    return [...new Set(splitLines(output.stdout))];
}

/** `docker images` lists the newest first, and an image can't be deleted before the images built on it. */
export async function deleteObjects(labels: Labels): Promise<void> {
    const containers = await listObjectIds({ listCommand: ['ps', '--all', '--quiet', '--no-trunc'], labels });
    if (containers.length > 0) {
        await runProgram({ program: Program.Docker, args: ['rm', '--force', '--volumes', ...containers] });
    }
    const networks = await listObjectIds({ listCommand: ['network', 'ls', '--quiet', '--no-trunc'], labels });
    if (networks.length > 0) await runProgram({ program: Program.Docker, args: ['network', 'rm', ...networks] });
    const volumes = await listObjectIds({ listCommand: ['volume', 'ls', '--quiet'], labels });
    if (volumes.length > 0)
        await runProgram({ program: Program.Docker, args: ['volume', 'rm', '--force', ...volumes] });
    const listImages = (): Promise<readonly string[]> =>
        listObjectIds({ listCommand: ['images', '--quiet', '--no-trunc'], labels });
    for (const image of await listImages()) {
        await runProgram({ program: Program.Docker, args: ['image', 'rm', '--force', image], isFailureAllowed: true });
    }
    const left = await listImages();
    if (left.length > 0) {
        await runProgram({ program: Program.Docker, args: ['image', 'rm', '--force', ...left] });
    }
}

export async function stopContainers(ids: readonly string[]): Promise<void> {
    if (ids.length > 0) await runProgram({ program: Program.Docker, args: ['stop', '--timeout', '5', ...ids] });
}
