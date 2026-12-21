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
