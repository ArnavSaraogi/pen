export enum Tool {
    ClaudeCode = 'claude-code',
    Gh = 'gh',
}

export interface ToolVersions {
    readonly claudeCode: string | undefined;
    readonly gh: string | undefined;
    readonly helper: number | undefined;
}

export interface ToolVersion {
    readonly tool: Tool;
    readonly version: string;
}

export interface ToolUpdate {
    readonly tool: Tool;
    readonly from: string | undefined;
    readonly to: string;
}

export enum ToolsVolumeStep {
    Installing = 'installing-tools',
    UpdateFailed = 'tools-update-failed',
}

export type ToolsVolumeProgress =
    | { readonly step: ToolsVolumeStep.Installing; readonly tools: readonly ToolVersion[] }
    | { readonly step: ToolsVolumeStep.UpdateFailed; readonly problem: string };

export interface UpdateToolsParams {
    /** GitHub allows more requests with a token. */
    readonly githubToken: string | undefined;
    readonly onProgress: (progress: ToolsVolumeProgress) => void;
}

export type InstallMissingToolsParams = UpdateToolsParams;
export type UpdateToolsOnceADayParams = UpdateToolsParams;
