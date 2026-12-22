export enum CheckStatus {
    Ok = 'ok',
    Warning = 'warning',
    Failure = 'failure',
}

export interface CheckResult {
    readonly status: CheckStatus;
    readonly message: string;
    readonly fix?: string | undefined;
}

export interface CheckPenSetupParams {
    readonly onResult: (result: CheckResult) => void;
}

export type SetupCheck = () => Promise<readonly CheckResult[]> | readonly CheckResult[];

export type ProblemParams = Pick<CheckResult, 'message' | 'fix'>;

export interface CheckVersionParams {
    readonly program: string;
    readonly version: string | undefined;
    readonly minimum: string;
}

export interface IsVersionAtLeastParams {
    readonly version: string;
    readonly minimum: string;
}
