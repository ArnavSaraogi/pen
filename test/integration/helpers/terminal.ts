import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';

export const PEN = join(import.meta.dirname, '..', '..', '..', 'bin', 'pen.js');

function listTestVariables(): string[] {
    const names = ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'PATH', 'HOME'];
    return names.flatMap((name) => {
        const value = process.env[name];
        return value === undefined || value === '' ? [] : ['-e', `${name}=${value}`];
    });
}

export interface OpenTerminalParams {
    readonly session: string;
    readonly command: string;
}

export interface Terminal {
    readScreen(): string;
    pressKeys(...keys: string[]): void;
    typeLine(line: string): void;
    waitFor(text: string | RegExp): Promise<string>;
    close(): void;
}

const WAIT_SECONDS = 600;

export function formatPenCommand(penArgs: readonly string[]): string {
    const quoted = penArgs.map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(' ');
    return `trap true INT; node ${PEN} ${quoted}; echo "PEN_EXIT=$?"; sleep 600`;
}

export function openTerminal({ session, command }: OpenTerminalParams): Terminal {
    execFileSync('tmux', [
        'new-session',
        '-d',
        '-s',
        session,
        '-x',
        '150',
        '-y',
        '40',
        ...listTestVariables(),
        command,
    ]);
    const readScreen = (): string => execFileSync('tmux', ['capture-pane', '-p', '-t', session], { encoding: 'utf8' });
    const pressKeys = (...keys: string[]): void => {
        execFileSync('tmux', ['send-keys', '-t', session, ...keys]);
    };
    return {
        readScreen,
        pressKeys,
        typeLine: (line) => {
            pressKeys('-l', line);
            pressKeys('Enter');
        },
        waitFor: async (text) => {
            const deadline = Date.now() + WAIT_SECONDS * 1000;
            for (;;) {
                const screen = readScreen();
                if (typeof text === 'string' ? screen.includes(text) : text.test(screen)) return screen;
                if (Date.now() > deadline) throw new Error(`timed out waiting for ${String(text)} on:\n${screen}`);
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
        },
        close: () => {
            spawnSync('tmux', ['kill-session', '-t', session], { stdio: 'ignore' });
        },
    };
}
