import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { RunError } from '../../platform/run-program/index.js';
import { BASE_IMAGE, PEN_USER } from '../base-image/index.js';
import { findDotfiles, type Dotfiles } from '../config/index.js';
import {
    deletePenDockerObjects,
    findMainContainer,
    isContainerRunning,
    mainContainerLabels,
} from '../pen-docker-objects/index.js';
import { cloneFolder, penPaths, workspaceFolder, writePenRecord, type PenRecord } from '../pen-records/index.js';
import { TOOLS_FOLDER, toolsVolumeName } from '../tools-volume/index.js';
import { determinePenEnvironment, runInPen } from '../run-in-pen/index.js';
import { StartPenContainerStep, type StartPenContainerParams, type StartedContainer } from './types.js';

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

function listPenMounts({
    record,
    dotfiles,
}: {
    record: PenRecord;
    dotfiles: Dotfiles | undefined;
}): readonly docker.Mount[] {
    const mounts: docker.Mount[] = [
        { kind: docker.MountKind.Bind, source: cloneFolder(record), target: workspaceFolder(record) },
        {
            kind: docker.MountKind.Bind,
            source: penPaths(record.name).claudeFolder,
            target: `${PEN_USER.home}/${claude.FOLDER_IN_HOME}`,
        },
        { kind: docker.MountKind.Volume, source: toolsVolumeName(), target: TOOLS_FOLDER },
    ];
    if (dotfiles !== undefined) {
        mounts.push({ kind: docker.MountKind.Bind, source: dotfiles.path, target: `${PEN_USER.home}/dotfiles` });
    }
    return mounts;
}

function startError({ error, logFile }: { error: PenError; logFile: string }): PenError {
    const logHint = `The full output is in ${logFile}`;
    const isRunError = error instanceof RunError;
    return new PenError({
        message: `starting the container failed: ${isRunError ? (error.message.split('\n')[0] ?? '') : error.message}`,
        hint: isRunError ? logHint : (error.hint ?? logHint),
    });
}

async function createPenContainer({
    record,
    dotfiles,
    logFile,
}: {
    record: PenRecord;
    dotfiles: Dotfiles | undefined;
    logFile: string;
}): Promise<string> {
    await deletePenDockerObjects(record.name);
    writePenRecord({ ...record, image: undefined });
    writeFileSync(logFile, '');
    return docker.runContainer({
        name: `pen-${record.name}`,
        image: BASE_IMAGE,
        user: PEN_USER.name,
        labels: mainContainerLabels(record.name),
        mounts: listPenMounts({ record, dotfiles }),
        logFile,
    });
}

export async function startPenContainer({
    record,
    config,
    secrets,
    signal,
    onProgress,
}: StartPenContainerParams): Promise<StartedContainer> {
    const { name } = record;
    const dotfiles = findDotfiles(config);
    const inPen = {
        workspaceFolder: workspaceFolder(record),
        environment: await determinePenEnvironment({ secrets, dotfiles }),
    };
    const container = await findMainContainer(name);
    const isSetUp = container !== undefined && record.image !== undefined;
    if (isSetUp && isContainerRunning(container)) return { ...inPen, containerId: container.id, record };

    const { buildLogFile: logFile } = penPaths(name);
    mkdirSync(dirname(logFile), { recursive: true });
    if (!isSetUp && !(await docker.hasImage(BASE_IMAGE))) {
        onProgress({ step: StartPenContainerStep.DownloadingImage });
        await docker.pullImage(BASE_IMAGE);
        signal?.throwIfAborted();
    }
    try {
        onProgress({ step: StartPenContainerStep.Starting });
        if (isSetUp) {
            await docker.startContainer({ containerId: container.id, logFile });
            writeLogEntry(`started pen ${name}`);
            return { ...inPen, containerId: container.id, record };
        }

        const containerId = await createPenContainer({ record, dotfiles, logFile });
        signal?.throwIfAborted();
        if (dotfiles !== undefined) {
            onProgress({ step: StartPenContainerStep.InstallingDotfiles });
            await runInPen({
                target: { ...inPen, containerId },
                command: ['sh', '-c', `cd "$HOME/dotfiles" && ${formatDotfilesInstallCommand(dotfiles)}`],
                logFile,
            });
            // `docker exec` exits with 0 when Ctrl-C interrupts it.
            signal?.throwIfAborted();
        }
        const finished = { ...record, image: BASE_IMAGE };
        writePenRecord(finished);
        writeLogEntry(`started pen ${name}`);
        return { ...inPen, containerId, record: finished };
    } catch (error) {
        if (error instanceof PenError) throw startError({ error, logFile });
        throw error;
    }
}
