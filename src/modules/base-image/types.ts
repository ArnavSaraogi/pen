export interface Machine {
    readonly platform: string;
    readonly arch: string;
    readonly userId: number | undefined;
}
