export enum PenDataPart {
    Container = 'container',
    Clone = 'clone',
    PenFolder = 'pen-folder',
    StartLog = 'start-log',
}

export interface DeletePenDataParams {
    readonly name: string;
    readonly parts: readonly PenDataPart[];
}
