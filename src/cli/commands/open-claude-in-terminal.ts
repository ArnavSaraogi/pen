import { constants } from 'node:os';
import { openClaude } from '../../modules/claude-in-pen/index.js';
import { listenForSignals } from '../terminal/index.js';
import { printProgress } from './progress-messages.js';
import type { OpenClaudeInTerminalParams } from './types.js';

export async function openClaudeInTerminal({ pen, chatMode }: OpenClaudeInTerminalParams): Promise<number> {
    const hangup = listenForSignals(['SIGHUP', 'SIGTERM']);
    try {
        const exitCode = await openClaude({ pen, chatMode, signal: hangup.signal, onProgress: printProgress });
        const received = hangup.receivedSignal();
        return received === undefined ? exitCode : 128 + constants.signals[received];
    } finally {
        hangup.stop();
    }
}
