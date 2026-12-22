import type * as claude from '../../integrations/claude/index.js';
import type { StartedContainer } from '../start-pen-container/index.js';

export enum OpenClaudeStep {
    Opening = 'opening-claude',
}

export interface OpenClaudeProgress {
    readonly step: OpenClaudeStep.Opening;
}

export interface OpenClaudeParams {
    readonly started: StartedContainer;
    readonly chatMode: claude.ChatMode;
    readonly signal: AbortSignal;
    readonly onProgress: (progress: OpenClaudeProgress) => void;
}
