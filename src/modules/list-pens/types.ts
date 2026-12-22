import type { UnsavedWork } from '../count-unsaved-work/index.js';
import type { PenRecord, UnreadableRecord } from '../pen-records/index.js';
import type { PenState } from '../pen-status/index.js';

export interface ListPensParams {
    readonly isRemovedIncluded: boolean;
}

export interface ListedPen {
    readonly record: PenRecord;
    readonly state: PenState;
    readonly unsavedWork: UnsavedWork | undefined;
    readonly unsavedWorkProblem: string | undefined;
}

export interface ListPensResult {
    readonly pens: readonly ListedPen[];
    readonly hiddenCount: number;
    readonly unreadable: readonly UnreadableRecord[];
}
