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

export enum MountKind {
    Volume = 'volume',
    Bind = 'bind',
}

export interface Mount {
    readonly kind: MountKind;
    readonly source: string;
    readonly target: string;
}

export interface CreateVolumeParams {
    readonly name: string;
    readonly labels: Labels;
}

export interface RunHelperContainerParams {
    readonly labels: Labels;
    readonly mounts: readonly Mount[];
    readonly script: string;
    readonly input?: string;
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
