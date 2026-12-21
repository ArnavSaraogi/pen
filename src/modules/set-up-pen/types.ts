import type * as claude from '../../integrations/claude/index.js';

export enum AnswerKind {
    Keep = 'keep',
    Replace = 'replace',
    Remove = 'remove',
}

export type ClaudeTokenAnswer =
    { readonly kind: AnswerKind.Keep } | { readonly kind: AnswerKind.Replace; readonly token: claude.Token };

export type GitHubTokenAnswer =
    { readonly kind: AnswerKind.Keep } | { readonly kind: AnswerKind.Replace; readonly token: string };

export type DotfilesAnswer =
    | { readonly kind: AnswerKind.Keep }
    | { readonly kind: AnswerKind.Replace; readonly path: string }
    | { readonly kind: AnswerKind.Remove };

export type CheckedAnswer<Answer> = { readonly answer: Answer } | { readonly problem: string };

export interface CheckClaudeTokenAnswerParams {
    readonly text: string;
    readonly current: claude.Token | undefined;
}

export interface CheckGitHubTokenAnswerParams {
    readonly text: string;
    readonly current: string | undefined;
}

export interface WriteSetupAnswersParams {
    readonly claudeToken: ClaudeTokenAnswer;
    readonly githubToken: GitHubTokenAnswer;
    readonly dotfiles: DotfilesAnswer;
}

export interface WriteSetupAnswersResult {
    readonly changed: boolean;
}
