export interface TokenAccount {
    readonly login: string;
    readonly expires: string | undefined;
}

export interface RequestParams {
    readonly token: string | undefined;
    readonly path: string;
}

export interface UnexpectedAnswerErrorParams {
    readonly response: Response;
    readonly what: string;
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

export interface HasFileParams {
    readonly token: string;
    readonly repo: string;
    readonly branch: string;
    readonly path: string;
}

export interface ReadLatestReleaseParams {
    /** GitHub allows more requests with a token. */
    readonly token: string | undefined;
    readonly repo: string;
}
