import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { UsageError } from '../../platform/errors/index.js';
import type {
    CommandHelp,
    FormatHelpParams,
    ParseOptionsParams,
    ParseOptionsResult,
    SplitCommandLineResult,
} from './types.js';

export const HELP_COMMAND = 'help';

export const GLOBAL_OPTIONS = {
    verbose: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean' },
} as const satisfies ParseArgsOptionsConfig;

const GLOBAL_OPTIONS_HELP: readonly (readonly [string, string])[] = [
    ['--verbose', 'show each docker, git and devcontainer command pen runs, and its output'],
    ['-h, --help', 'show help (also `pen <command> --help`)'],
    ['--version', "show pen's version"],
];

export function splitCommandLine(argv: readonly string[]): SplitCommandLineResult {
    const index = argv.findIndex((argument) => !argument.startsWith('-'));
    if (index === -1) return { globalArguments: argv, commandName: undefined, commandArguments: [] };
    return { globalArguments: argv.slice(0, index), commandName: argv[index], commandArguments: argv.slice(index + 1) };
}

export function parseOptions({ args, options }: ParseOptionsParams): ParseOptionsResult {
    try {
        const { positionals, values } = parseArgs({ args: [...args], options, allowPositionals: true, strict: true });
        return { positionals, values: values as ParseOptionsResult['values'] };
    } catch (error) {
        throw new UsageError({ message: error instanceof Error ? error.message : String(error) });
    }
}

function formatColumns(rows: readonly (readonly [string, string])[]): string[] {
    const width = Math.max(0, ...rows.map(([left]) => left.length));
    return rows.map(([left, right]) => `  ${left.padEnd(width)}   ${right}`);
}

export function formatHelp({ commands }: FormatHelpParams): string {
    const lines = [
        'pen: run coding agents in isolated containers, one per task.',
        '',
        'Usage: pen <command> [options]',
        '',
    ];
    if (commands.length > 0) {
        lines.push('Commands:', ...formatColumns(commands.map((command) => [command.usage, command.summary])), '');
    }
    lines.push('Options for every command:', ...formatColumns(GLOBAL_OPTIONS_HELP), '');
    return lines.join('\n');
}

export function formatCommandHelp(command: CommandHelp): string {
    const lines = [`Usage: pen ${command.usage}`, '', `${command.summary}.`];
    if (command.details && command.details.length > 0) lines.push('', ...command.details);
    lines.push('', 'Options for every command:', ...formatColumns(GLOBAL_OPTIONS_HELP), '');
    return lines.join('\n');
}
