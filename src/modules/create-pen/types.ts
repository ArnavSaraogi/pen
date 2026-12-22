import type { PreparePenProgress } from '../prepare-pen/index.js';
import type { RunningPen } from '../run-in-pen/index.js';

export enum CreatePenOutcome {
    Created = 'created',
    Interrupted = 'interrupted',
}

export type CreatePenResult =
    | { readonly outcome: CreatePenOutcome.Created; readonly pen: RunningPen }
    | { readonly outcome: CreatePenOutcome.Interrupted };

export interface CreatePenParams {
    readonly repo: string;
    readonly name: string;
    readonly fromBranch: string | undefined;
    readonly signal: AbortSignal;
    readonly onProgress: (progress: PreparePenProgress) => void;
}
