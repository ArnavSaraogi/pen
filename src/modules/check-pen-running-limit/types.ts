import type { Config } from '../config/index.js';

export interface CheckPenRunningLimitParams {
    readonly config: Config;
    readonly name: string;
}
