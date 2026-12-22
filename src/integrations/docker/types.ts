export enum Access {
    Working = 'working',
    NotInstalled = 'not-installed',
    NeedsSudo = 'needs-sudo',
    NotRunning = 'not-running',
    Broken = 'broken',
}

export type Status =
    | { readonly access: Access.Working; readonly version: string }
    | { readonly access: Access.NotInstalled | Access.NeedsSudo | Access.NotRunning }
    | { readonly access: Access.Broken; readonly error: string };

export type Labels = Readonly<Record<string, string>>;

export interface Mount {
    readonly source: string;
    readonly target: string;
    readonly isReadOnly?: boolean;
}

export interface NameImageParams {
    readonly image: string;
    readonly name: string;
}

export interface RunHelperContainerParams {
    readonly image: string;
    readonly user: string;
    readonly labels: Labels;
    readonly mounts: readonly Mount[];
    readonly script: string;
}

export enum ContainerState {
    Created = 'created',
    Running = 'running',
    Paused = 'paused',
    Restarting = 'restarting',
    Removing = 'removing',
    Exited = 'exited',
    Dead = 'dead',
}

export interface Container {
    readonly id: string;
    readonly state: ContainerState | undefined;
    readonly labelValue: string;
}

export interface RunContainerParams {
    readonly name: string;
    readonly image: string;
    readonly user: string;
    readonly labels: Labels;
    readonly mounts: readonly Mount[];
    readonly logFile: string;
}

export interface CopyFolderIntoContainerParams {
    readonly containerId: string;
    readonly folder: string;
    readonly folderInContainer: string;
    readonly logFile: string;
}

export interface StartContainerParams {
    readonly containerId: string;
    readonly logFile: string;
}

export interface RunInContainerParams {
    readonly containerId: string;
    readonly command: readonly string[];
    readonly environment?: Readonly<Record<string, string>>;
    readonly workingFolder?: string;
    readonly isInteractive?: boolean;
    readonly isFailureAllowed?: boolean;
    readonly logFile?: string;
}
