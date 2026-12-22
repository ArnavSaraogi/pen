export enum PenState {
    /** Claude is running. */
    Active = 'active',
    Idle = 'idle',
    Stopped = 'stopped',
    Removed = 'removed',
}

export interface DeterminePenStateParams {
    readonly hasClone: boolean;
    readonly isContainerRunning: boolean;
    readonly isClaudeRunning: boolean;
}

export interface PenStatus {
    readonly state: PenState;
    readonly runningContainerId: string | undefined;
}
