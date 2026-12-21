/** Also the names in secrets.json. */
export enum TokenName {
    OauthToken = 'CLAUDE_CODE_OAUTH_TOKEN',
    ApiKey = 'ANTHROPIC_API_KEY',
}

export interface Token {
    readonly name: TokenName;
    readonly value: string;
}

export interface FormatInstallScriptParams {
    readonly toolsFolder: string;
    readonly version: string;
}

export enum ChatMode {
    New = 'new',
    Continue = 'continue',
    Pick = 'pick',
}

export interface HasChatParams {
    readonly claudeFolder: string;
    readonly workspaceFolder: string;
}
