export enum ConfigKind {
    Image = 'image',
    Dockerfile = 'dockerfile',
    Compose = 'compose',
}

export interface RepoConfig {
    readonly configuration: Readonly<Record<string, unknown>>;
    readonly configFile: string;
    readonly kind: ConfigKind;
}

export interface ReadRepoConfigParams {
    readonly name: string;
    readonly cloneFolder: string;
}

export interface WriteGeneratedConfigParams {
    readonly name: string;
    readonly repoConfig: RepoConfig;
}

export interface ComposeModel {
    readonly services: readonly { readonly name: string; readonly isBuilt: boolean }[];
    readonly volumes: readonly string[];
    readonly networks: readonly string[];
}

export interface FormatComposeOverrideParams {
    readonly model: ComposeModel;
    readonly mainService: string;
    readonly name: string;
}
