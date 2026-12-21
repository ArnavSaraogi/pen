import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { constants } from 'node:os';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { dirname, join } from 'node:path';
import { PenError } from '../errors/index.js';
import { assertNever } from '../enums/index.js';
import { hideTokens } from '../hide-tokens/index.js';
import { isVerbose } from '../verbosity/index.js';
import {
    Program,
    type FormatCommandParams,
    type ProgramOutput,
    type RunErrorParams,
    type RunProgramParams,
} from './types.js';

const ERROR_OUTPUT_LINES = 5;

export class RunError extends PenError {
    readonly command: string;
    readonly output: ProgramOutput;

    constructor({ command, output }: RunErrorParams) {
        const printed = hideTokens(output.stderr.trim() || output.stdout.trim());
        const tail = printed.split('\n').slice(-ERROR_OUTPUT_LINES).join('\n');
        super({
            message: `\`${command}\` failed with exit code ${output.exitCode}${tail ? `:\n${tail}` : '.'}`,
            hint: 'Rerun with --verbose to see every command pen runs and its output.',
        });
        this.name = 'RunError';
        this.command = command;
        this.output = output;
    }
}

function quoteForShell(argument: string): string {
    return /^[A-Za-z0-9_@%+=:,./-]+$/.test(argument) ? argument : `'${argument.replaceAll("'", `'\\''`)}'`;
}

export function formatCommand({ program, args }: FormatCommandParams): string {
    return hideTokens([program, ...args].map(quoteForShell).join(' '));
}

function devcontainerCliFile(): string {
    const require = createRequire(import.meta.url);
    return join(dirname(require.resolve('@devcontainers/cli/package.json')), 'devcontainer.js');
}

function commandFor(program: Program): { readonly command: string; readonly prefix: readonly string[] } {
    switch (program) {
        case Program.Docker:
        case Program.Git:
            return { command: program, prefix: [] };
        case Program.Devcontainer:
            return { command: process.execPath, prefix: [devcontainerCliFile()] };
        default:
            return assertNever(program);
    }
}

function exitCodeOf({ code, signal }: { code: number | null; signal: NodeJS.Signals | null }): number {
    if (code !== null) return code;
    const number = signal ? constants.signals[signal] : undefined;
    return 128 + (number ?? 0);
}

export function runProgram(params: RunProgramParams): Promise<ProgramOutput> {
    const { program, args, logFile, isInteractive = false, isFailureAllowed = false } = params;
    const shown = formatCommand({ program, args });
    const { command, prefix } = commandFor(program);

    if (isVerbose()) process.stderr.write(`$ ${shown}\n`);
    if (logFile !== undefined) appendFileSync(logFile, `$ ${shown}\n`);

    return new Promise((resolve, reject) => {
        const child = spawn(command, [...prefix, ...args], {
            cwd: params.cwd,
            env: { ...process.env, ...params.env },
            stdio: isInteractive ? 'inherit' : [params.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        });

        let stdout = '';
        let stderr = '';
        const capture = ({ stream, collect }: { stream: Readable | null; collect: (text: string) => void }): void => {
            if (!stream) return;
            stream.setEncoding('utf8');
            stream.on('data', collect);
            if (!isVerbose() && logFile === undefined) return;
            createInterface({ input: stream, crlfDelay: Infinity }).on('line', (line) => {
                const hiddenLine = `${hideTokens(line)}\n`;
                if (isVerbose()) process.stderr.write(hiddenLine);
                if (logFile !== undefined) appendFileSync(logFile, hiddenLine);
            });
        };
        capture({ stream: child.stdout, collect: (text) => (stdout += text) });
        capture({ stream: child.stderr, collect: (text) => (stderr += text) });

        if (params.input !== undefined && child.stdin) {
            child.stdin.on('error', () => undefined);
            child.stdin.end(params.input);
        }

        child.on('error', (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') {
                reject(
                    new PenError({
                        message: `${program} isn't installed, or isn't on your PATH.`,
                        hint: 'Run `pen doctor` to check everything pen needs.',
                    }),
                );
            } else {
                reject(error);
            }
        });

        child.on('close', (code, signal) => {
            const output = { exitCode: exitCodeOf({ code, signal }), stdout, stderr };
            if (!isFailureAllowed && output.exitCode !== 0) reject(new RunError({ command: shown, output }));
            else resolve(output);
        });
    });
}
