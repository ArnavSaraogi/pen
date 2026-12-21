export interface Target {
    readonly workspaceFolder: string;
    readonly overrideConfigFile: string;
    readonly idLabels: Readonly<Record<string, string>>;
    readonly composeProjectName: string;
}

export interface RepoConfiguration {
    readonly configuration: Readonly<Record<string, unknown>>;
    readonly configFile: string;
}

export interface ReadRepoConfigurationParams {
    readonly workspaceFolder: string;
    readonly composeProjectName: string;
}

export interface BuildImageParams {
    readonly workspaceFolder: string;
    readonly imageName: string;
    readonly labels: Readonly<Record<string, string>>;
    readonly composeProjectName: string;
    readonly logFile: string;
}

export enum MountKind {
    Bind = 'bind',
    Volume = 'volume',
}

export interface Mount {
    readonly kind: MountKind;
    readonly source: string;
    readonly target: string;
    readonly isExternal?: boolean;
}

export interface StartParams {
    readonly target: Target;
    readonly mounts: readonly Mount[];
    /** The devcontainer CLI passes these to the setup commands without writing them to the container's files. */
    readonly secretsFile: string;
    readonly logFile: string;
}

export interface RunInContainerParams {
    readonly target: Target;
    readonly command: readonly string[];
    readonly environment: Readonly<Record<string, string>>;
    readonly pathFolders?: readonly string[];
    readonly isInteractive?: boolean;
    readonly isFailureAllowed?: boolean;
    readonly logFile?: string;
}
