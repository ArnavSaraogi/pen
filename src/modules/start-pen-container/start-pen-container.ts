import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as claude from '../../integrations/claude/index.js';
import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { writeLogEntry } from '../../platform/log/index.js';
import { RunError } from '../../platform/run-program/index.js';
import { BASE_IMAGE, PEN_USER } from '../base-image/index.js';
import { checkDotfiles, findDotfiles, installDotfiles } from '../dotfiles/index.js';
import {
    deletePenContainer,
    findPenContainer,
    isContainerRunning,
    penContainerLabels,
} from '../pen-containers/index.js';
import { cloneFolder, penPaths, updatePenRecord, workspaceFolder, type PenRecord } from '../pen-records/index.js';
import { TOOLS_FOLDER, toolsVolumeName } from '../tools-volume/index.js';
import { determinePenEnvironment } from '../run-in-pen/index.js';
import { StartPenContainerStep, type StartPenContainerParams, type StartedContainer } from './types.js';

function listPenMounts(record: PenRecord): readonly docker.Mount[] {
    return [
        { kind: docker.MountKind.Bind, source: cloneFolder(record), target: workspaceFolder(record) },
        {
            kind: docker.MountKind.Bind,
            source: penPaths(record.name).claudeFolder,
            target: `${PEN_USER.home}/${claude.FOLDER_IN_HOME}`,
        },
        { kind: docker.MountKind.Volume, source: toolsVolumeName(), target: TOOLS_FOLDER },
    ];
}

function startError({ error, logFile }: { error: PenError; logFile: string }): PenError {
    const logHint = `The full output is in ${logFile}`;
    const isRunError = error instanceof RunError;
    return new PenError({
        message: `starting the container failed: ${isRunError ? (error.message.split('\n')[0] ?? '') : error.message}`,
        hint: isRunError ? logHint : (error.hint ?? logHint),
    });
}

async function createPenContainer({ record, logFile }: { record: PenRecord; logFile: string }): Promise<string> {
    await deletePenContainer(record.name);
    updatePenRecord({ name: record.name, changes: { isSetUp: false } });
    writeFileSync(logFile, '');
    return docker.runContainer({
        name: `pen-${record.name}`,
        image: BASE_IMAGE,
        user: PEN_USER.name,
        labels: penContainerLabels(record.name),
        mounts: listPenMounts(record),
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
        name,
        workspaceFolder: workspaceFolder(record),
        environment: await determinePenEnvironment({ secrets, hasDotfiles: dotfiles !== undefined }),
    };
    const container = await findPenContainer(name);
    const isSetUp = container !== undefined && record.isSetUp;
    if (isSetUp && isContainerRunning(container)) return { ...inPen, containerId: container.id };

    if (!isSetUp && dotfiles !== undefined) checkDotfiles(dotfiles);
    const { startLogFile: logFile } = penPaths(name);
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
            return { ...inPen, containerId: container.id };
        }

        const containerId = await createPenContainer({ record, logFile });
        signal?.throwIfAborted();
        if (dotfiles !== undefined) {
            onProgress({ step: StartPenContainerStep.InstallingDotfiles });
            await installDotfiles({ dotfiles, target: { ...inPen, containerId }, logFile, signal });
        }
        updatePenRecord({ name, changes: { isSetUp: true } });
        writeLogEntry(`started pen ${name}`);
        return { ...inPen, containerId };
    } catch (error) {
        if (error instanceof PenError) throw startError({ error, logFile });
        throw error;
    }
}
