import * as docker from '../../integrations/docker/index.js';
import { PenError } from '../../platform/errors/index.js';
import { RunError } from '../../platform/run-program/index.js';
import { PenLabel, type PenContainer } from './types.js';

export function penContainerLabels(name: string): docker.Labels {
    return { [PenLabel.Name]: name };
}

export async function listPenContainers(): Promise<ReadonlyMap<string, PenContainer>> {
    const containers = await docker.listContainers(PenLabel.Name);
    return new Map(containers.map((container) => [container.labelValue, container]));
}

export async function findPenContainer(name: string): Promise<PenContainer | undefined> {
    return (await listPenContainers()).get(name);
}

export function isContainerRunning(container: PenContainer): boolean {
    return container.state === docker.ContainerState.Running;
}

export async function listRunningPenNames(): Promise<readonly string[]> {
    const containers = await listPenContainers();
    return [...containers].filter(([, container]) => isContainerRunning(container)).map(([name]) => name);
}

export async function deletePenContainer(name: string): Promise<void> {
    const container = await findPenContainer(name);
    if (container === undefined) return;
    try {
        await docker.deleteContainer(container.id);
    } catch (error) {
        if (!(error instanceof RunError)) throw error;
        throw new PenError({
            message: `couldn't delete the container of ${name}: ${error.message.split('\n')[0] ?? error.message}`,
            hint: `Run \`pen rm ${name} --force\` again, or see \`docker ps -a --filter label=${PenLabel.Name}=${name}\`.`,
        });
    }
}
