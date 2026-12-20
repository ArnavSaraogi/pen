import { isAbsolute } from 'node:path';
import { findEnumMember, assertNever } from '../../platform/enums/index.js';
import { PenError } from '../../platform/errors/index.js';
import { findJsonFile, isJsonObject, writeFileAtomically } from '../../platform/json-file/index.js';
import { configFile, expandHome } from '../../platform/paths/index.js';
import { ConfigSetting, DotfilesSetting, type Config, type Dotfiles } from './types.js';

export const DEFAULT_DOTFILES_INSTALL = 'install.sh';

function settingError(message: string): PenError {
    return new PenError({
        message: `${configFile()}: ${message}`,
        hint: 'The settings are dotfiles.path, dotfiles.install and maxRunning. Fix the file, or run `pen setup`.',
    });
}

function readDotfilesSetting(value: unknown): NonNullable<Config['dotfiles']> {
    if (!isJsonObject(value)) throw settingError('"dotfiles" should be an object, like {"path": "~/dotfiles"}.');
    const dotfiles: { path?: string; install?: string } = {};
    for (const [key, inner] of Object.entries(value)) {
        if (typeof inner !== 'string' || inner.trim() === '') {
            throw settingError(`"dotfiles.${key}" should be a non-empty string.`);
        }
        const setting = findEnumMember({ enumObject: DotfilesSetting, value: key });
        switch (setting) {
            case DotfilesSetting.Path:
                if (!isAbsolute(expandHome(inner))) {
                    throw settingError('"dotfiles.path" should be an absolute path, or start with ~/.');
                }
                dotfiles.path = inner;
                break;
            case DotfilesSetting.Install:
                dotfiles.install = inner;
                break;
            case undefined:
                throw settingError(`unknown setting "dotfiles.${key}".`);
            default:
                return assertNever(setting);
        }
    }
    return dotfiles;
}

function readMaxRunningSetting(value: unknown): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
        throw settingError('"maxRunning" should be a whole number, 1 or more.');
    }
    return value;
}

export function readConfig(): Config {
    const raw = findJsonFile({
        file: configFile(),
        fixHint: 'Fix the file by hand, or delete it and run `pen setup`.',
    });
    if (raw === undefined) return {};
    if (!isJsonObject(raw)) throw settingError('expected a JSON object.');

    let config: Config = {};
    for (const [key, value] of Object.entries(raw)) {
        const setting = findEnumMember({ enumObject: ConfigSetting, value: key });
        switch (setting) {
            case ConfigSetting.Dotfiles:
                config = { ...config, dotfiles: readDotfilesSetting(value) };
                break;
            case ConfigSetting.MaxRunning:
                config = { ...config, maxRunning: readMaxRunningSetting(value) };
                break;
            case undefined:
                throw settingError(`unknown setting "${key}".`);
            default:
                return assertNever(setting);
        }
    }
    return config;
}

export function writeConfig(config: Config): void {
    writeFileAtomically({ file: configFile(), text: `${JSON.stringify(config, null, 2)}\n`, mode: 0o644 });
}

export function findDotfiles(config: Config): Dotfiles | undefined {
    const path = config.dotfiles?.path;
    if (path === undefined) return undefined;
    return { path: expandHome(path), install: config.dotfiles?.install ?? DEFAULT_DOTFILES_INSTALL };
}
