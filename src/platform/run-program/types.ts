export enum Program {
    Docker = 'docker',
    Git = 'git',
    Devcontainer = 'devcontainer',
}

export interface RunProgramParams {
    readonly program: Program;
    readonly args: readonly string[];
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly input?: string;
    readonly isFailureAllowed?: boolean;
    readonly isInteractive?: boolean;
    readonly logFile?: string;
}

export interface ProgramOutput {
    readonly exitCode: number;
    readonly stdout: string;
    readonly stderr: string;
}

export interface FormatCommandParams {
    readonly program: string;
    readonly args: readonly string[];
}

export interface RunErrorParams {
    readonly command: string;
    readonly output: ProgramOutput;
}
