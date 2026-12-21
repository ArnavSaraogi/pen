export interface Prompter {
    ask(question: string): Promise<string>;
    askHidden(question: string): Promise<string>;
    close(): void;
    readonly isInteractive: boolean;
}
