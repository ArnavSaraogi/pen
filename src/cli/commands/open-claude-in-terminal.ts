import { constants } from 'node:os';
import { openClaude } from '../../modules/claude-in-pen/index.js';
import { listenForSignals } from '../terminal/index.js';
import { printProgress } from './progress-messages.js';
import type { OpenClaudeInTerminalParams } from './types.js';

export async function openClaudeInTerminal({ started, chatMode }: OpenClaudeInTerminalParams): Promise<number> {
    const hangup = listenForSignals(['SIGHUP', 'SIGTERM']);
    try {
        const exitCode = await openClaude({ started, chatMode, signal: hangup.signal, onProgress: printProgress });
        const received = hangup.receivedSignal();
        // Claude's devcontainer exec can linger after Claude stops.
        if (received !== undefined) process.exit(128 + constants.signals[received]);
        return exitCode;
    } finally {
        hangup.stop();
    }
}
