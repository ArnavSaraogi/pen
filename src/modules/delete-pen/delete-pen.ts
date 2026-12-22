import { rmSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import * as docker from '../../integrations/docker/index.js';
import { BASE_IMAGE } from '../base-image/index.js';
import { PenLabel, deletePenContainer } from '../pen-containers/index.js';
import { penPaths } from '../pen-records/index.js';
import type { DeleteWholePenParams } from './types.js';

/** Files made as root inside a container can't be deleted from the machine. */
async function deleteFolder({ name, folder }: { name: string; folder: string }): Promise<void> {
    try {
        rmSync(folder, { recursive: true, force: true });
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'EACCES' && code !== 'EPERM') throw error;
        await docker.runHelperContainer({
            image: BASE_IMAGE,
            user: 'root',
            labels: { [PenLabel.Helper]: name },
            mounts: [{ source: dirname(folder), target: '/parent' }],
            script: `rm -rf -- "/parent/${basename(folder)}"`,
        });
    }
}

/** The record and the chats stay, for `pen resume`. */
export async function deleteContainerAndClone(name: string): Promise<void> {
    await deletePenContainer(name);
    await deleteFolder({ name, folder: penPaths(name).cloneParentFolder });
}

export async function deleteWholePen({ name, isStartLogKept = false }: DeleteWholePenParams): Promise<void> {
    await deleteContainerAndClone(name);
    await deleteFolder({ name, folder: penPaths(name).penFolder });
    if (!isStartLogKept) rmSync(penPaths(name).startLogFile, { force: true });
}
