export const HIDDEN_TOKEN = '[hidden]';

const MIN_TOKEN_LENGTH = 8;

const tokens = new Set<string>();

const TOKEN_PATTERNS: readonly RegExp[] = [
    /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
    /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
    /\bsk-ant-[A-Za-z0-9_-]{16,}/g,
];

export function addTokenToHide(value: string | undefined): void {
    for (const line of value?.split(/\r?\n/) ?? []) {
        if (line.length >= MIN_TOKEN_LENGTH) tokens.add(line);
    }
}

export function hideTokens(text: string): string {
    let hidden = text;
    for (const token of tokens) hidden = hidden.split(token).join(HIDDEN_TOKEN);
    for (const pattern of TOKEN_PATTERNS) hidden = hidden.replace(pattern, HIDDEN_TOKEN);
    return hidden;
}
