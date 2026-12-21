import { basename } from 'node:path';
import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { RunError } from '../../platform/run-program/index.js';
import { PenLabel, type DetermineWorkspaceFolderParams, type PenContainer } from './types.js';

const MAIN_VALUE = 'true';

export function penLabels(name: string): docker.Labels {
    return { [PenLabel.Name]: name };
}

export function mainContainerLabels(name: string): docker.Labels {
    return { [PenLabel.Name]: name, [PenLabel.Main]: MAIN_VALUE };
}

export function penImageName(name: string): string {
    return `pen-${name}`;
}

export function composeProjectName(name: string): string {
    return `pen-${name}`;
}

export async function listPenContainers(name: string): Promise<readonly PenContainer[]> {
    const containers = await docker.listContainers({ withLabels: penLabels(name), labelKeys: [PenLabel.Main] });
    return containers
        .map(({ id, name: containerName, state, labels }) => ({
            id,
            name: containerName,
            state,
            isMain: labels[PenLabel.Main] === MAIN_VALUE,
        }))
        .sort((first, second) => Number(second.isMain) - Number(first.isMain));
}

export async function findMainContainer(name: string): Promise<PenContainer | undefined> {
    return (await listPenContainers(name)).find((container) => container.isMain);
}

export function isContainerRunning(container: PenContainer): boolean {
    return container.state === docker.ContainerState.Running;
}

export async function determineWorkspaceFolder({
    cloneFolder,
    containerId,
}: DetermineWorkspaceFolderParams): Promise<string> {
    const details = await docker.findContainerDetails(containerId);
    let best: { source: string; destination: string } | undefined;
    for (const { source, destination } of details?.mounts ?? []) {
        const holdsClone = cloneFolder === source || cloneFolder.startsWith(`${source}/`);
        if (holdsClone && source.length > (best?.source.length ?? -1)) best = { source, destination };
    }
    if (best === undefined) return `/workspaces/${basename(cloneFolder)}`;
    return best.destination + cloneFolder.slice(best.source.length);
}

export async function listMainContainers(): Promise<ReadonlyMap<string, PenContainer>> {
    const containers = await docker.listContainers({
        withLabels: { [PenLabel.Main]: MAIN_VALUE },
        labelKeys: [PenLabel.Name],
    });
    const byPen = new Map<string, PenContainer>();
    for (const { id, name, state, labels } of containers) {
        const pen = labels[PenLabel.Name] ?? '';
        if (pen !== '') byPen.set(pen, { id, name, state, isMain: true });
    }
    return byPen;
}

export async function listRunningPenNames(): Promise<readonly string[]> {
    const containers = await listMainContainers();
    return [...containers].filter(([, container]) => isContainerRunning(container)).map(([name]) => name);
}

export async function deletePenDockerObjects(name: string): Promise<void> {
    try {
        await docker.deleteObjects(penLabels(name));
    } catch (error) {
        if (!(error instanceof RunError)) throw error;
        throw new PenError({
            message: `couldn't delete the Docker objects of ${name}: ${error.message.split('\n')[0] ?? error.message}`,
            hint: `Run \`pen rm ${name} --force\` again, or see \`docker ps -a --filter label=${PenLabel.Name}=${name}\`.`,
        });
    }
}
