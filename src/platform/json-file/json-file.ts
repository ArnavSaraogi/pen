import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { PenError, errorMessage } from '../errors/index.js';
import type { ReadJsonFileParams, WriteFileAtomicallyParams } from './types.js';

/** Node's own message can quote part of the file, and the file can hold tokens. */
function formatParsePosition(error: unknown): string {
    const position = /\(line \d+ column \d+\)/.exec(errorMessage(error))?.[0];
    return position === undefined ? '' : ` ${position}`;
}

export function findJsonFile({ file, fixHint }: ReadJsonFileParams): unknown {
    let text: string;
    try {
        text = readFileSync(file, 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw new PenError({ message: `couldn't read ${file}: ${errorMessage(error)}`, hint: fixHint });
    }
    try {
        return JSON.parse(text) as unknown;
    } catch (error) {
        throw new PenError({ message: `${file} isn't valid JSON${formatParsePosition(error)}.`, hint: fixHint });
    }
}

export function isJsonObject(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function writeFileAtomically({ file, text, mode }: WriteFileAtomicallyParams): void {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, text, { mode });
    chmodSync(temporary, mode);
    renameSync(temporary, file);
}
