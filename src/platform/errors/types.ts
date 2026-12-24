export enum ExitCode {
    Success = 0,
    Failure = 1,
    Usage = 2,
    /** 128 + SIGINT, as shells report Ctrl-C. */
    Interrupted = 130,
}

export interface PenErrorParams {
    readonly message: string;
    readonly hint?: string | undefined;
    readonly exitCode?: ExitCode;
}

export interface UsageErrorParams {
    readonly message: string;
    readonly hint?: string;
}
