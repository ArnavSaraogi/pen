import type { UnreadableRecord } from '../pen-records/index.js';
import type { PenStatus } from '../read-pen-status/index.js';

export interface ListPensParams {
    readonly isRemovedIncluded: boolean;
}

export interface ListPensResult {
    readonly pens: readonly PenStatus[];
    readonly hiddenCount: number;
    readonly unreadable: readonly UnreadableRecord[];
}
