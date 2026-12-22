import type { Config } from '../config/index.js';
import type { Secrets } from '../secrets/index.js';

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

export interface SetupFiles {
    readonly config: Config | undefined;
    readonly secrets: Secrets | undefined;
}

export type SetupCheck = (files: SetupFiles) => Promise<readonly CheckResult[]> | readonly CheckResult[];

export interface IsVersionAtLeastParams {
    readonly version: string;
    readonly minimum: string;
}
