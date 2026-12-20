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
