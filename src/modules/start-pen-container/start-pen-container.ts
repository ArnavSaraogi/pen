import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as claude from '../../integrations/claude/index.js';
import * as devcontainer from '../../integrations/devcontainer/index.js';
import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { secretsFile } from '../../platform/paths/index.js';
import { RunError } from '../../platform/run-program/index.js';
import { findDotfiles, type Dotfiles } from '../config/index.js';
import { readRepoConfig, writeGeneratedConfig } from '../generated-config/index.js';
import {
    PenLabel,
    composeProjectName,
    determineWorkspaceFolder,
    findMainContainer,
    isContainerRunning,
    penImageName,
    penLabels,
} from '../pen-docker-objects/index.js';
import { cloneFolder, penPaths, writePenRecord } from '../pen-records/index.js';
import { TOOLS_FOLDER, toolsVolumeName } from '../tools-volume/index.js';
import { determinePenEnvironment, penDevcontainerTarget, runInPen } from '../run-in-pen/index.js';
import {
    StartPenContainerStep,
    type DetermineUserParams,
    type PenUser,
    type StartPenContainerParams,
    type StartedContainer,
} from './types.js';

const METADATA_LABEL = 'devcontainer.metadata';
const ROOT_HINT =
    'Claude refuses to skip permission prompts as root. Set "remoteUser" in devcontainer.json to a non-root user (in the devcontainers images, "node" or "vscode").';

/** The devcontainer spec's order: the last remoteUser, else containerUser, else the image's user. */
export function determineUser({ metadata, imageUser }: DetermineUserParams): string {
    let remoteUser: string | undefined;
    let containerUser: string | undefined;
    for (const entry of Array.isArray(metadata) ? (metadata as unknown[]) : [metadata]) {
        if (typeof entry !== 'object' || entry === null) continue;
        const { remoteUser: remote, containerUser: container } = entry as {
            remoteUser?: unknown;
            containerUser?: unknown;
        };
        if (typeof remote === 'string' && remote !== '') remoteUser = remote;
        if (typeof container === 'string' && container !== '') containerUser = container;
    }
    const user = remoteUser ?? containerUser ?? (imageUser === '' ? 'root' : imageUser);
    return user.split(':')[0] ?? user;
}

function parseMetadata(labels: Readonly<Record<string, string>>): unknown {
    try {
        return JSON.parse(labels[METADATA_LABEL] ?? '[]');
    } catch {
        return [];
    }
}

export function formatDotfilesInstallCommand(dotfiles: Dotfiles): string {
    const [first = '', ...rest] = dotfiles.install.trim().split(/\s+/);
    let isScript: boolean;
    try {
        isScript = statSync(join(dotfiles.path, first)).isFile() && !first.includes('/');
    } catch {
        isScript = false;
    }
    return [isScript ? `./${first}` : first, ...rest].join(' ');
}

/** The devcontainer CLI doesn't label Compose images. */
async function buildPenImage({
    name,
    clone,
    logFile,
}: {
    name: string;
    clone: string;
    logFile: string;
}): Promise<void> {
    const image = penImageName(name);
    const labels = penLabels(name);
    await devcontainer.buildImage({
        workspaceFolder: clone,
        imageName: image,
        labels,
        composeProjectName: composeProjectName(name),
        logFile,
    });
    if ((await docker.findImageDetails(image))?.labels[PenLabel.Name] !== name) {
        await docker.addImageLabels({ image, labels, logFile });
    }
    const leftover = devcontainer.determineCliImageName(clone);
    const leftoverDetails = await docker.findImageDetails(leftover);
    if (leftoverDetails !== undefined && leftoverDetails.labels[PenLabel.Name] !== name) {
        await docker.deleteImage({ image: leftover, logFile });
    }
}

async function readImageUser(name: string): Promise<PenUser> {
    const image = penImageName(name);
    const details = await docker.findImageDetails(image);
    if (details === undefined) {
        throw new PenError({
            message: `the image ${image} is missing.`,
            hint: `Run \`pen resume ${name}\` to build it again.`,
        });
    }
    const user = determineUser({ metadata: parseMetadata(details.labels), imageUser: details.user });
    if (user === 'root' || user === '0')
        throw new PenError({ message: 'the container would run as root.', hint: ROOT_HINT });

    const script = [
        'entry=$(getent passwd "$1" 2>/dev/null || grep "^$1:" /etc/passwd)',
        'echo "uid=$(echo "$entry" | cut -d: -f3)"',
        'echo "home=$(echo "$entry" | cut -d: -f6)"',
        'test -f /etc/debian_version && echo debian=yes',
        'command -v git >/dev/null 2>&1 && echo git=yes',
        'true',
    ].join('\n');
    const output = await docker.runScriptInImage({ image, labels: penLabels(name), script, args: [user] });
    const facts = new Map(
        output
            .trim()
            .split('\n')
            .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)] as const),
    );
    if (facts.get('debian') !== 'yes') {
        throw new PenError({
            message: "the container isn't Debian or Ubuntu based, which pen needs.",
            hint: "Use a Debian- or Ubuntu-based image, as most devcontainer images are (Alpine isn't supported).",
        });
    }
    const home = facts.get('home') ?? '';
    if (home === '') {
        throw new PenError({
            message: `the container has no user "${user}".`,
            hint: 'Check "remoteUser" in devcontainer.json.',
        });
    }
    if (facts.get('uid') === '0')
        throw new PenError({ message: `the container's user "${user}" is root.`, hint: ROOT_HINT });
    if (facts.get('git') !== 'yes') {
        throw new PenError({
            message: 'the container has no git, which Claude needs.',
            hint: 'Install git in the image, or add the feature "ghcr.io/devcontainers/features/git:1" to devcontainer.json.',
        });
    }
    return { user, home };
}

async function readContainerUser({ name, containerId }: { name: string; containerId: string }): Promise<PenUser> {
    const details = await docker.findContainerDetails(containerId);
    if (details === undefined) {
        throw new PenError({
            message: `the container for ${name} disappeared.`,
            hint: `Run \`pen resume ${name}\`: it builds what's missing.`,
        });
    }
    const user = determineUser({ metadata: parseMetadata(details.labels), imageUser: details.user });
    const claudeMount = details.mounts.find((mount) => mount.source === penPaths(name).claudeFolder);
    if (claudeMount === undefined) {
        throw new PenError({
            message: `the container for ${name} doesn't have its Claude folder mounted.`,
            hint: `It wasn't made by this pen: delete it with \`docker rm -f ${containerId.slice(0, 12)}\` and run \`pen resume ${name}\`.`,
        });
    }
    return { user, home: dirname(claudeMount.destination) };
}

function listPenMounts({
    name,
    home,
    dotfiles,
}: {
    name: string;
    home: string;
    dotfiles: Dotfiles | undefined;
}): readonly devcontainer.Mount[] {
    return [
        {
            kind: devcontainer.MountKind.Bind,
            source: penPaths(name).claudeFolder,
            target: `${home}/${claude.FOLDER_IN_HOME}`,
        },
        ...(dotfiles === undefined
            ? []
            : [{ kind: devcontainer.MountKind.Bind, source: dotfiles.path, target: `${home}/dotfiles` }]),
        { kind: devcontainer.MountKind.Volume, source: toolsVolumeName(), target: TOOLS_FOLDER, isExternal: true },
    ];
}

function startError({
    error,
    isBuilding,
    logFile,
}: {
    error: PenError;
    isBuilding: boolean;
    logFile: string;
}): PenError {
    const message = error instanceof RunError ? (error.message.split('\n')[0] ?? error.message) : error.message;
    return new PenError({
        message: `${isBuilding ? 'building' : 'starting'} the container failed: ${message}`,
        hint:
            error instanceof RunError
                ? `The full output is in ${logFile}`
                : (error.hint ?? `The full output is in ${logFile}`),
    });
}

export async function startPenContainer({
    record,
    config,
    secrets,
    onProgress,
}: StartPenContainerParams): Promise<StartedContainer> {
    const { name } = record;
    const clone = cloneFolder(record);
    const dotfiles = findDotfiles(config);
    const isDotfilesPending = record.image === undefined;
    const existing = await findMainContainer(name);

    if (existing !== undefined && isContainerRunning(existing) && !isDotfilesPending) {
        const user = await readContainerUser({ name, containerId: existing.id });
        const workspaceFolder = await determineWorkspaceFolder({ cloneFolder: clone, containerId: existing.id });
        const environment = await determinePenEnvironment({ secrets, home: user.home, dotfiles });
        return { containerId: existing.id, record, ...user, workspaceFolder, environment };
    }

    const { buildLogFile } = penPaths(name);
    mkdirSync(dirname(buildLogFile), { recursive: true });
    try {
        const repoConfig = await readRepoConfig({ name, cloneFolder: clone });
        let user: PenUser;
        if (existing === undefined) {
            writeFileSync(buildLogFile, '');
            onProgress({ step: StartPenContainerStep.Building });
            await buildPenImage({ name, clone, logFile: buildLogFile });
            user = await readImageUser(name);
        } else {
            if (!isContainerRunning(existing)) onProgress({ step: StartPenContainerStep.Starting });
            user = await readContainerUser({ name, containerId: existing.id });
        }
        await writeGeneratedConfig({ name, repoConfig });

        const containerId = await devcontainer.start({
            target: penDevcontainerTarget(record),
            mounts: listPenMounts({ name, home: user.home, dotfiles }),
            secretsFile: secretsFile(),
            logFile: buildLogFile,
        });
        const workspaceFolder = await determineWorkspaceFolder({ cloneFolder: clone, containerId });
        const environment = await determinePenEnvironment({ secrets, home: user.home, dotfiles });

        if ((existing === undefined || isDotfilesPending) && dotfiles !== undefined) {
            onProgress({ step: StartPenContainerStep.InstallingDotfiles });
            await runInPen({
                pen: record,
                environment,
                command: ['sh', '-c', `cd "$HOME/dotfiles" && ${formatDotfilesInstallCommand(dotfiles)}`],
                logFile: buildLogFile,
            });
        }
        let current = record;
        if (isDotfilesPending) {
            current = { ...record, image: penImageName(name) };
            writePenRecord(current);
        }
        if (existing === undefined || !isContainerRunning(existing)) writeLogEntry(`started pen ${name}`);
        return { containerId, record: current, ...user, workspaceFolder, environment };
    } catch (error) {
        if (error instanceof PenError)
            throw startError({ error, isBuilding: existing === undefined, logFile: buildLogFile });
        throw error;
    }
}
