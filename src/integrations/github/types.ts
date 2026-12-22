export interface TokenAccount {
    readonly login: string;
    readonly expires: string | undefined;
}

export interface FindAnswerParams {
    readonly token: string;
    readonly path: string;
    readonly action: string;
    readonly missingStatuses: readonly number[];
}

export interface Answer {
    readonly headers: Headers;
    readField(name: string): string;
}

export interface Repository {
    readonly fullName: string;
    readonly defaultBranch: string;
}

export interface ReadRepositoryParams {
    readonly token: string;
    readonly repo: string;
}

export interface HasBranchParams {
    readonly token: string;
    readonly repo: string;
    readonly branch: string;
}
