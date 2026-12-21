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
