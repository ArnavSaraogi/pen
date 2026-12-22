import type * as claude from '../../integrations/claude/index.js';
import type { RunningPen } from '../run-in-pen/index.js';

export enum OpenClaudeStep {
    Opening = 'opening-claude',
}

export interface OpenClaudeProgress {
    readonly step: OpenClaudeStep.Opening;
}

export interface OpenClaudeParams {
    readonly pen: RunningPen;
    readonly chatMode: claude.ChatMode;
    readonly signal: AbortSignal;
    readonly onProgress: (progress: OpenClaudeProgress) => void;
}
