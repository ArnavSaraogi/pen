export interface RunWithPenLockParams<Result> {
    readonly name: string;
    readonly run: () => Promise<Result>;
}
