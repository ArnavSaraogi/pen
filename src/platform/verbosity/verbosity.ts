import { Verbosity } from './types.js';

let verbosity = Verbosity.Quiet;

export function setVerbosity(value: Verbosity): void {
    verbosity = value;
}

export function isVerbose(): boolean {
    return verbosity === Verbosity.Verbose;
}
