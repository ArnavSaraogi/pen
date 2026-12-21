export interface ReadJsonFileParams {
    readonly file: string;
    readonly fixHint: string;
}

export interface WriteFileAtomicallyParams {
    readonly file: string;
    readonly text: string;
    readonly mode: number;
}
