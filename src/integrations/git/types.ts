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

export interface WorktreeLink {
    readonly gitFolder: string;
    readonly dotGitPath: string;
}

export interface CountChangedFilesParams {
    readonly folder: string;
    readonly worktree?: { readonly gitFolder: string; readonly path: string };
    readonly excludedPaths?: readonly string[];
}

export interface CountUnpushedCommitsParams {
    readonly folder: string;
    readonly branch: string;
}

export interface CountDetachedHeadCommitsParams {
    readonly folder: string;
    readonly gitFolder?: string;
}
