import { rmSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import * as docker from '../../integrations/docker/index.js';
import { assertNever } from '../../platform/enums/index.js';
import { deletePenDockerObjects, penLabels } from '../pen-docker-objects/index.js';
import { penPaths } from '../pen-records/index.js';
import { PenDataPart, type DeletePenDataParams } from './types.js';

const DELETION_ORDER: readonly PenDataPart[] = [
    PenDataPart.DockerObjects,
    PenDataPart.GeneratedConfig,
    PenDataPart.Clone,
    PenDataPart.PenFolder,
    PenDataPart.BuildLog,
];

/** Files made as root inside a container can't be deleted from the machine. */
async function deleteFolder({ name, folder }: { name: string; folder: string }): Promise<void> {
    try {
        rmSync(folder, { recursive: true, force: true });
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'EACCES' && code !== 'EPERM') throw error;
        await docker.runHelperContainer({
            labels: penLabels(name),
            mounts: [{ kind: docker.MountKind.Bind, source: dirname(folder), target: '/parent' }],
            script: `rm -rf -- "/parent/${basename(folder)}"`,
        });
    }
}

async function deletePart({ name, part }: { name: string; part: PenDataPart }): Promise<void> {
    const paths = penPaths(name);
    switch (part) {
        case PenDataPart.DockerObjects:
            await deletePenDockerObjects(name);
            return;
        case PenDataPart.GeneratedConfig:
            rmSync(paths.generatedConfigFolder, { recursive: true, force: true });
            return;
        case PenDataPart.Clone:
            await deleteFolder({ name, folder: paths.cloneParentFolder });
            return;
        case PenDataPart.PenFolder:
            await deleteFolder({ name, folder: paths.penFolder });
            return;
        case PenDataPart.BuildLog:
            rmSync(paths.buildLogFile, { force: true });
            return;
        default:
            assertNever(part);
    }
}

export async function deletePenData({ name, parts }: DeletePenDataParams): Promise<void> {
    for (const part of DELETION_ORDER) {
        if (parts.includes(part)) await deletePart({ name, part });
    }
}
