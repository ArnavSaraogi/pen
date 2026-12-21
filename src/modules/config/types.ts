export interface Config {
    readonly dotfiles?: {
        readonly path?: string;
        readonly install?: string;
    };
    readonly maxRunning?: number;
}

export enum ConfigSetting {
    Dotfiles = 'dotfiles',
    MaxRunning = 'maxRunning',
}

export enum DotfilesSetting {
    Path = 'path',
    Install = 'install',
}

export interface Dotfiles {
    readonly path: string;
    readonly install: string;
}
