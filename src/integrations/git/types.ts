export interface Setting {
    readonly key: string;
    readonly value: string;
}

export interface CredentialEnvironmentParams {
    readonly token: string | undefined;
    readonly extraSettings?: readonly Setting[];
}

export interface CloneRepositoryParams {
    readonly token: string;
    readonly repo: string;
    readonly branch: string;
    readonly folder: string;
}

export interface Identity {
    readonly name: string;
    readonly email: string;
}

export interface RunHostGitParams {
    readonly args: readonly string[];
    readonly folder: string;
}
