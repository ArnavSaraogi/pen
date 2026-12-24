import { readFileSync } from 'node:fs';
import {
    GLOBAL_OPTIONS,
    HELP_COMMAND,
    formatCommandHelp,
    formatHelp,
    parseOptions,
    splitCommandLine,
} from './arguments/index.js';
import { COMMANDS, type Command } from './commands/index.js';
import { COMPLETE_COMMAND, formatForZsh, suggestedWords, type CompletablePen } from './completion/index.js';
import { printMessage, printResult } from './terminal/index.js';
import { findErrorHint } from '../modules/error-hints/index.js';
import { hasClone, listPenRecords } from '../modules/pen-records/index.js';
import { KEEP_DAYS, purgeUnusedPensOnceADay } from '../modules/purge-unused-pens/index.js';
import { listSecretNames } from '../modules/secrets/index.js';
import { ExitCode, PenError, UsageError, errorMessage } from '../platform/errors/index.js';
import { setLogCommandLine, writeLogEntry } from '../platform/log/index.js';
import { Verbosity, setVerbosity } from '../platform/verbosity/index.js';
import { hideTokens } from '../platform/hide-tokens/index.js';

export interface RunPenParams {
    readonly argv: readonly string[];
    readonly commands: readonly Command[];
}

export function readVersion(): string {
    const text = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
    return (JSON.parse(text) as { version: string }).version;
}

async function runDailyPurge(keptNames: readonly string[]): Promise<void> {
    const { purged, problem } = await purgeUnusedPensOnceADay({ keptNames });
    if (purged.length > 0)
        printMessage(`pen: purged ${purged.join(', ')}: removed and not used for ${KEEP_DAYS} days.`);
    if (problem !== undefined)
        printMessage(`pen: couldn't purge old removed pens (pen tries again tomorrow): ${problem}`);
}

function listCompletablePens(): readonly CompletablePen[] {
    return listPenRecords().records.map((record) => ({
        name: record.name,
        repo: record.repo,
        isRemoved: !hasClone(record),
    }));
}

async function runCommandLine({ argv, commands }: RunPenParams): Promise<number> {
    const findCommand = (name: string) => commands.find((command) => command.name === name);
    const { globalArguments, commandName, commandArguments } = splitCommandLine(argv);
    const leading = parseOptions({ args: globalArguments, options: GLOBAL_OPTIONS }).values;
    if (leading.verbose === true) setVerbosity(Verbosity.Verbose);

    if (leading.version === true) {
        printResult(readVersion());
        return ExitCode.Success;
    }
    if (commandName === undefined) {
        printResult(formatHelp({ commands }));
        return leading.help === true || argv.length === 0 ? ExitCode.Success : ExitCode.Usage;
    }
    if (commandName === HELP_COMMAND) {
        const target = commandArguments[0] === undefined ? undefined : findCommand(commandArguments[0]);
        printResult(target ? formatCommandHelp(target) : formatHelp({ commands }));
        return ExitCode.Success;
    }

    if (commandName === COMPLETE_COMMAND) {
        const suggestions = suggestedWords({
            typedWords: commandArguments,
            commands,
            pens: listCompletablePens(),
            listSecretNames,
        });
        printResult(formatForZsh(suggestions));
        return ExitCode.Success;
    }

    const command = findCommand(commandName);
    if (!command) throw new UsageError({ message: `unknown command "${commandName}".` });

    const parsed = parseOptions({ args: commandArguments, options: { ...GLOBAL_OPTIONS, ...command.options } });
    if (parsed.values.verbose === true) setVerbosity(Verbosity.Verbose);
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
    if (command.isDailyPurgeSkipped !== true) await runDailyPurge(parsed.positionals);
    return command.run(parsed);
}

export async function runPen(params: RunPenParams): Promise<number> {
    setLogCommandLine(params.argv);
    try {
        return await runCommandLine(params);
    } catch (error) {
        if (error instanceof PenError) {
            printMessage(hideTokens(`pen: ${error.message}`));
            const hint = findErrorHint(error);
            if (hint !== undefined) printMessage(hideTokens(hint));
            if (!(error instanceof UsageError)) writeLogEntry(`error: ${error.message}`);
            return error.exitCode;
        }
        const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
        printMessage(hideTokens(`pen: unexpected error: ${message}`));
        printMessage('This is a bug in pen. Please report it with the output above.');
        writeLogEntry(`error: ${errorMessage(error)}`);
        return ExitCode.Failure;
    }
}

export function main(argv: readonly string[]): Promise<number> {
    return runPen({ argv, commands: COMMANDS });
}
