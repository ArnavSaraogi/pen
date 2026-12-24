import { createInterface, type Interface } from 'node:readline';
import { text } from 'node:stream/consumers';
import { PenError } from '../../platform/errors/index.js';
import type { Prompter } from './types.js';

const CTRL_C = '\u0003';
const CTRL_D = '\u0004';
const BACKSPACE = '\u007f';
// eslint-disable-next-line no-control-regex -- they start with the ESC control character.
const ESCAPE_SEQUENCE = /\x1b\[[0-9;?]*[A-Za-z~]/g;
const SEVERAL_LINES = /[\r\n]+[^\r\n]/;

function cancelledError(): PenError {
    return new PenError({ message: 'cancelled; nothing was saved.', hint: 'Run the command again when ready.' });
}

function severalLinesError(): PenError {
    return new PenError({
        message: 'that has more than one line; nothing was saved.',
        hint: 'Paste a single line. To save a secret with several lines, run `pen secrets set <name> < file`.',
    });
}

class LinePrompter implements Prompter {
    readonly isInteractive = false;
    readonly #lines: string[] = [];
    #waiting: ((line: string | undefined) => void) | undefined;
    #ended = false;
    readonly #reader: Interface;

    constructor() {
        this.#reader = createInterface({ input: process.stdin, terminal: false });
        this.#reader.on('line', (line) => {
            const waiting = this.#waiting;
            this.#waiting = undefined;
            if (waiting) waiting(line);
            else this.#lines.push(line);
        });
        this.#reader.on('close', () => {
            this.#ended = true;
            this.#waiting?.(undefined);
        });
    }

    #nextLine(): Promise<string | undefined> {
        if (this.#lines.length > 0) return Promise.resolve(this.#lines.shift());
        if (this.#ended) return Promise.resolve(undefined);
        return new Promise((resolve) => (this.#waiting = resolve));
    }

    async ask(question: string): Promise<string> {
        process.stderr.write(question);
        const line = await this.#nextLine();
        process.stderr.write('\n');
        if (line === undefined) throw cancelledError();
        return line.trim();
    }

    askHidden(question: string): Promise<string> {
        return this.ask(question);
    }

    close(): void {
        this.#reader.close();
    }
}

class TerminalPrompter implements Prompter {
    readonly isInteractive = true;

    ask(question: string): Promise<string> {
        const reader = createInterface({ input: process.stdin, output: process.stderr });
        return new Promise((resolve, reject) => {
            let answered = false;
            reader.on('SIGINT', () => {
                reader.close();
                process.stderr.write('\n');
            });
            reader.on('close', () => {
                if (!answered) reject(cancelledError());
            });
            reader.question(question, (answer) => {
                answered = true;
                reader.close();
                resolve(answer.trim());
            });
        });
    }

    askHidden(question: string): Promise<string> {
        const input = process.stdin;
        process.stderr.write(question);
        return new Promise((resolve, reject) => {
            let value = '';
            const finish = () => {
                input.off('data', onData);
                input.setRawMode(false);
                input.pause();
                process.stderr.write('\n');
            };
            const onData = (chunk: string) => {
                const typed = chunk.replace(ESCAPE_SEQUENCE, '');
                if (SEVERAL_LINES.test(typed)) {
                    finish();
                    reject(severalLinesError());
                    return;
                }
                for (const character of typed) {
                    if (character === '\r' || character === '\n') {
                        finish();
                        resolve(value.trim());
                        return;
                    }
                    if (character === CTRL_C || character === CTRL_D) {
                        finish();
                        reject(cancelledError());
                        return;
                    }
                    if (character === BACKSPACE || character === '\b') value = value.slice(0, -1);
                    else if (character >= ' ') value += character;
                }
            };
            input.setRawMode(true);
            input.setEncoding('utf8');
            input.on('data', onData);
            input.resume();
        });
    }

    close(): void {
        // Each question opens and closes its own reader.
    }
}

export function createPrompter(): Prompter {
    return process.stdin.isTTY ? new TerminalPrompter() : new LinePrompter();
}

export async function readPipedInput(): Promise<string> {
    return (await text(process.stdin)).replace(/[\r\n]+$/, '');
}
