import type * as docker from '../../integrations/docker/index.js';

export enum PenLabel {
    Name = 'pen.name',
    Main = 'pen.main',
}

export interface PenContainer {
    readonly id: string;
    readonly name: string;
    readonly state: docker.ContainerState | undefined;
    readonly isMain: boolean;
}

export interface DetermineWorkspaceFolderParams {
    readonly cloneFolder: string;
    readonly containerId: string;
}
