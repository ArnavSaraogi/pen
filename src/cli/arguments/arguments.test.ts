import { describe, expect, it } from 'vitest';
import { UsageError } from '../../platform/errors/index.js';
import { formatCommandHelp, formatHelp, parseOptions, splitCommandLine } from './arguments.js';

describe('splitCommandLine', () => {
    it('splits off options given before the command', () => {
        expect(splitCommandLine(['--verbose', 'ls', '--all'])).toEqual({
            globalArguments: ['--verbose'],
            commandName: 'ls',
            commandArguments: ['--all'],
        });
    });

    it('has no command when only options are given', () => {
        expect(splitCommandLine(['--help'])).toEqual({
            globalArguments: ['--help'],
            commandName: undefined,
            commandArguments: [],
        });
    });
});

describe('parseOptions', () => {
    it('turns a wrong option into a usage error', () => {
        expect(() => parseOptions({ args: ['--nope'], options: {} })).toThrow(UsageError);
    });

    it('returns positionals and values', () => {
        expect(parseOptions({ args: ['a', '--all'], options: { all: { type: 'boolean' } } })).toEqual({
            positionals: ['a'],
            values: { all: true },
        });
    });
});

describe('help', () => {
    const command = { usage: 'rm <name> [--force]', summary: 'Delete a pen', details: ['More about it.'] };

    it('lists the commands, aligned', () => {
        const text = formatHelp({ commands: [command, { usage: 'ls', summary: 'List pens' }] });
        expect(text).toContain('  rm <name> [--force]   Delete a pen');
        expect(text).toContain('  ls                    List pens');
        expect(text).toContain('--verbose');
    });

    it("shows a command's usage, summary and details", () => {
        const text = formatCommandHelp(command);
        expect(text).toContain('Usage: pen rm <name> [--force]');
        expect(text).toContain('Delete a pen.');
        expect(text).toContain('More about it.');
    });
});
