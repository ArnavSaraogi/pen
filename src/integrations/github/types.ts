export interface TokenAccount {
    readonly login: string;
    readonly expires: string | undefined;
}

export interface FindAnswerParams {
    readonly token: string;
    readonly path: string;
    /** For errors: "GitHub answered HTTP 500 when <action>." */
    readonly action: string;
    /** What GitHub answers when there's nothing there. */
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
