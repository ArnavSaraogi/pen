import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { logFile } from '../paths/index.js';
import { formatCommand } from '../run-program/index.js';
import { hideTokens } from '../hide-tokens/index.js';

export const LOG_LIMIT_BYTES = 1_000_000;

let commandLine = 'pen';
let warnedOnce = false;

export function setLogCommandLine(argv: readonly string[]): void {
    commandLine = formatCommand({ program: 'pen', args: argv });
}

function rotateIfFull(file: string): void {
    try {
        if (statSync(file).size >= LOG_LIMIT_BYTES) renameSync(file, `${file}.1`);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
}

export function writeLogEntry(message: string): void {
    const file = logFile();
    try {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        rotateIfFull(file);
        const line = `${new Date().toISOString()} ${commandLine}: ${message.replaceAll('\n', ' ')}`;
        appendFileSync(file, `${hideTokens(line)}\n`);
    } catch (error) {
        if (!warnedOnce) {
            warnedOnce = true;
            process.stderr.write(`pen: couldn't write ${file}: ${(error as Error).message}\n`);
        }
    }
}
