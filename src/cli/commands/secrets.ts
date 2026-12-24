import { checkNewSecretName, deleteSecret, listSecretNames, saveSecret } from '../../modules/secrets/index.js';
import { assertNever, findEnumMember } from '../../platform/enums/index.js';
import { ExitCode, UsageError } from '../../platform/errors/index.js';
import { ArgumentKind } from '../arguments/index.js';
import { createPrompter, printMessage, printResult, readPipedInput } from '../terminal/index.js';
import { SecretsSubcommand, type Command } from './types.js';

const USAGE = 'secrets set <name> | rm <name> | ls';

function usageError(): UsageError {
    return new UsageError({ message: 'wrong arguments for "pen secrets".', hint: `Usage: pen ${USAGE}` });
}

function readNameArgument(name: string | undefined): string {
    if (name === undefined) throw usageError();
    return name;
}

async function readSecretValue(name: string): Promise<string> {
    if (!process.stdin.isTTY) return readPipedInput();
    const prompter = createPrompter();
    try {
        return await prompter.askHidden(`Value of ${name}: `);
    } finally {
        prompter.close();
    }
}

async function setSecret(name: string): Promise<void> {
    checkNewSecretName(name);
    saveSecret({ name, value: await readSecretValue(name) });
    printResult(`saved ${name}. Pens get new secrets the next time you open Claude or a shell.`);
}

function printSecretNames(): void {
    const names = listSecretNames();
    if (names.length === 0) printMessage('No secrets yet. Add one with `pen secrets set <name>`.');
    else printResult(names.join('\n'));
}

export const secretsCommand: Command = {
    name: 'secrets',
    usage: USAGE,
    summary: 'Give every pen API keys and other secrets',
    details: [
        'Commands in a pen find each secret in the environment variable with its name.',
        '`set` asks for the value, or reads a file: `pen secrets set <name> < key.pem`.',
        "`ls` lists the names. pen's own tokens aren't in the list: `pen setup` changes those.",
    ],
    positionals: { min: 1, max: 2 },
    subcommands: [
        { name: SecretsSubcommand.Set, summary: 'Save or replace a secret', kind: ArgumentKind.Secret },
        { name: SecretsSubcommand.Delete, summary: 'Delete a secret', kind: ArgumentKind.Secret },
        { name: SecretsSubcommand.List, summary: 'List the names' },
    ],
    // The purge logs the whole command line, and people type NAME=value.
    isDailyPurgeSkipped: true,
    async run({ positionals: [word = '', name] }) {
        const subcommand = findEnumMember({ enumObject: SecretsSubcommand, value: word });
        switch (subcommand) {
            case SecretsSubcommand.Set:
                await setSecret(readNameArgument(name));
                break;
            case SecretsSubcommand.Delete:
                deleteSecret(readNameArgument(name));
                printResult(`deleted ${name}`);
                break;
            case SecretsSubcommand.List:
                if (name !== undefined) throw usageError();
                printSecretNames();
                break;
            case undefined:
                throw usageError();
            default:
                assertNever(subcommand);
        }
        return ExitCode.Success;
    },
};
