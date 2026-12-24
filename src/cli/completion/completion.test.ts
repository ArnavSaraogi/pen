import { describe, expect, it } from 'vitest';
import { COMMANDS } from '../commands/index.js';
import { suggestedWords } from './completion.js';

const PENS = [
    { name: 'add-tests', repo: 'me/app', isRemoved: false },
    { name: 'old-idea', repo: 'me/app', isRemoved: true },
];

function suggest(...words: string[]): string[] {
    return suggestedWords({
        typedWords: words,
        commands: COMMANDS,
        pens: PENS,
        listSecretNames: () => ['STRIPE_API_KEY'],
    }).map(({ word }) => word);
}

describe('suggested words', () => {
    it('are the commands first, also after a global option', () => {
        const names = COMMANDS.map(({ name }) => name);
        expect(suggest('')).toEqual(names);
        expect(suggest('re')).toEqual(names);
        expect(suggest('--verbose', '')).toEqual(names);
    });

    it('are the pens a command takes', () => {
        expect(suggest('shell', '')).toEqual(['add-tests']);
        expect(suggest('stop', '')).toEqual(['add-tests']);
        expect(suggest('resume', '')).toEqual(['add-tests', 'old-idea']);
        expect(suggest('rm', '--force', 'old')).toEqual(['add-tests', 'old-idea']);
    });

    it('are the subcommands, then the secrets one takes', () => {
        expect(suggest('secrets', '')).toEqual(['set', 'rm', 'ls']);
        expect(suggest('secrets', 'set', '')).toEqual(['STRIPE_API_KEY']);
        expect(suggest('secrets', 'rm', '')).toEqual(['STRIPE_API_KEY']);
        expect(suggest('secrets', 'ls', '')).toEqual([]);
        expect(suggest('secrets', 'rm', 'STRIPE_API_KEY', '')).toEqual([]);
    });

    it("are the command's options after a dash, without the ones already typed", () => {
        expect(suggest('-')).toEqual(['--verbose', '--help', '--version']);
        expect(suggest('rm', 'add-tests', '--')).toEqual(['--force', '--purge']);
        expect(suggest('rm', '--force', '--')).toEqual(['--purge']);
        expect(suggest('shell', '--')).toEqual([]);
    });

    it('are nothing when the arguments are complete or unknown', () => {
        expect(suggest('shell', 'add-tests', '')).toEqual([]);
        expect(suggest('new', '')).toEqual([]);
        expect(suggest('ls', '')).toEqual([]);
        expect(suggest('frobnicate', '')).toEqual([]);
    });
});
