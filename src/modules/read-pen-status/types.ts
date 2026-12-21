import type { PenContainer } from '../pen-docker-objects/index.js';
import type { PenRecord } from '../pen-records/index.js';
import type { UnsavedWork } from '../count-unsaved-work/index.js';

export enum PenState {
    Active = 'active',
    Idle = 'idle',
    Stopped = 'stopped',
    Removed = 'removed',
}

export enum ContainerPresence {
    Running = 'running',
    Stopped = 'stopped',
    Missing = 'missing',
}

export interface DeterminePenStateParams {
    readonly hasClone: boolean;
    readonly container: ContainerPresence;
    readonly isClaudeRunning: boolean;
}

export interface PenStatus {
    readonly record: PenRecord;
    readonly state: PenState;
    readonly container: PenContainer | undefined;
    readonly unsavedWork: UnsavedWork | undefined;
    readonly unsavedWorkProblem: string | undefined;
}

export interface ReadPenStatusParams {
    readonly record: PenRecord;
    readonly container: PenContainer | undefined;
}
