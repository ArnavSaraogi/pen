export interface Prompter {
    ask(question: string): Promise<string>;
    askHidden(question: string): Promise<string>;
    close(): void;
    readonly isInteractive: boolean;
}

export interface SignalListener {
    readonly signal: AbortSignal;
    receivedSignal(): NodeJS.Signals | undefined;
    stop(): void;
}

export interface FormatTimeAgoParams {
    readonly then: Date;
    readonly now: Date;
}
