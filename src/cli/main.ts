import { readFileSync } from 'node:fs';
import {
    GLOBAL_OPTIONS,
    HELP_COMMAND,
    formatCommandHelp,
    formatHelp,
    parseOptions,
    splitCommandLine,
} from './arguments/index.js';
import { COMMANDS, findCommand } from './commands/index.js';
import { printMessage, printResult } from './terminal/index.js';
import { ExitCode, PenError, UsageError } from '../platform/errors/index.js';

export function readVersion(): string {
    const text = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
    return (JSON.parse(text) as { version: string }).version;
}

async function runCommandLine(argv: readonly string[]): Promise<number> {
    const { globalArguments, commandName, commandArguments } = splitCommandLine(argv);
    const leading = parseOptions({ args: globalArguments, options: GLOBAL_OPTIONS }).values;

    if (leading.version === true) {
        printResult(readVersion());
        return ExitCode.Success;
    }
    if (commandName === undefined) {
        printResult(formatHelp({ commands: COMMANDS }));
        return leading.help === true || argv.length === 0 ? ExitCode.Success : ExitCode.Usage;
    }
    if (commandName === HELP_COMMAND) {
        const target = commandArguments[0] === undefined ? undefined : findCommand(commandArguments[0]);
        printResult(target ? formatCommandHelp(target) : formatHelp({ commands: COMMANDS }));
        return ExitCode.Success;
    }

    const command = findCommand(commandName);
    if (!command) throw new UsageError({ message: `unknown command "${commandName}".` });

    const parsed = parseOptions({ args: commandArguments, options: { ...GLOBAL_OPTIONS, ...command.options } });
    if (leading.help === true || parsed.values.help === true) {
        printResult(formatCommandHelp(command));
        return ExitCode.Success;
    }
    if (parsed.values.version === true) {
        printResult(readVersion());
        return ExitCode.Success;
    }
    const { min, max } = command.positionals;
    if (parsed.positionals.length < min || parsed.positionals.length > max) {
        throw new UsageError({
            message: `wrong number of arguments for "pen ${command.name}".`,
            hint: `Usage: pen ${command.usage}`,
        });
    }
    return command.run(parsed);
}

export async function main(argv: readonly string[]): Promise<number> {
    try {
        return await runCommandLine(argv);
    } catch (error) {
        if (error instanceof PenError) {
            printMessage(`pen: ${error.message}`);
            if (error.hint) printMessage(error.hint);
            return error.exitCode;
        }
        const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
        printMessage(`pen: unexpected error: ${message}`);
        printMessage('This is a bug in pen. Please report it with the output above.');
        return ExitCode.Failure;
    }
}
