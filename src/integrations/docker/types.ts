export enum Access {
    Working = 'working',
    NotInstalled = 'not-installed',
    NeedsSudo = 'needs-sudo',
    NotRunning = 'not-running',
    Broken = 'broken',
}

export type Versions =
    | {
          readonly access: Access.Working;
          readonly server: string;
          readonly buildx: string | undefined;
          readonly compose: string | undefined;
      }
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
    readonly name: string;
    readonly state: ContainerState | undefined;
    /** Docker gives an empty string for a label the container doesn't have. */
    readonly labels: Labels;
}

export interface ListContainersParams {
    readonly withLabels: Labels;
    readonly labelKeys: readonly string[];
}

export interface ReadComposeModelParams {
    readonly projectName: string;
    readonly files: readonly string[];
    readonly folder: string;
}

export interface ImageDetails {
    readonly labels: Labels;
    readonly user: string;
}

export interface ContainerMount {
    readonly source: string;
    readonly destination: string;
}

export interface ContainerDetails {
    readonly labels: Labels;
    readonly user: string;
    readonly mounts: readonly ContainerMount[];
    readonly imageId: string;
}

export interface AddImageLabelsParams {
    readonly image: string;
    readonly labels: Labels;
    readonly logFile: string;
}

export interface DeleteImageParams {
    readonly image: string;
    readonly logFile: string;
}

export interface RunScriptInImageParams {
    readonly image: string;
    readonly labels: Labels;
    readonly script: string;
    readonly args: readonly string[];
}

export enum InspectedKind {
    Image = 'image',
    Container = 'container',
}

export interface RunContainerParams {
    readonly name: string;
    readonly image: string;
    readonly user: string;
    readonly labels: Labels;
    readonly mounts: readonly Mount[];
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
