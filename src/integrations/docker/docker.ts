import { PenError } from '../../platform/errors/index.js';
import { Program, runProgram, type ProgramOutput } from '../../platform/run-program/index.js';
import { findEnumMember } from '../../platform/enums/index.js';
import {
    Access,
    ContainerState,
    type Container,
    type CreateVolumeParams,
    type Labels,
    type ListContainersParams,
    type Mount,
    type ReadComposeModelParams,
    type RunHelperContainerParams,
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
