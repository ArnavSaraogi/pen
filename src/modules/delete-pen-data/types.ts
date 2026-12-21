export enum PenDataPart {
    DockerObjects = 'docker-objects',
    GeneratedConfig = 'generated-config',
    Clone = 'clone',
    PenFolder = 'pen-folder',
    BuildLog = 'build-log',
}

export interface DeletePenDataParams {
    readonly name: string;
    readonly parts: readonly PenDataPart[];
}
