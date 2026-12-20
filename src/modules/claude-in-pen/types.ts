import type * as claude from '../../integrations/claude/index.js';
import type { StartedContainer } from '../start-pen-container/index.js';

export enum OpenClaudeStep {
    NoChatYet = 'no-chat-yet',
    Opening = 'opening-claude',
}

export type OpenClaudeProgress =
    { readonly step: OpenClaudeStep.NoChatYet; readonly name: string } | { readonly step: OpenClaudeStep.Opening };

export interface OpenClaudeParams {
    readonly started: StartedContainer;
    readonly chatMode: claude.ChatMode;
    readonly signal: AbortSignal;
    readonly onProgress: (progress: OpenClaudeProgress) => void;
}
