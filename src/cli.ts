import { readFileSync } from 'node:fs';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { commands, findCommand, type Command } from './commands/index.js';
import { autoPrune } from './commands/prune.js';
import { PenError, UsageError } from './errors.js';
import { logEvent, setInvocation } from './log.js';
import { redact, setVerbose } from './run.js';

const globalOptions = {
  verbose: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' },
} satisfies ParseArgsOptionsConfig;

const globalHelp: [string, string][] = [
  ['--verbose', 'show each docker, git and devcontainer command pen runs, and its output'],
  ['-h, --help', 'show help (also `pen <command> --help`)'],
  ['--version', "show pen's version"],
];

export function version(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  return pkg.version;
}

function table(rows: [string, string][]): string[] {
  const width = Math.max(0, ...rows.map(([left]) => left.length));
  return rows.map(([left, right]) => `  ${left.padEnd(width)}   ${right}`);
}

export function helpText(): string {
  const lines = [
    'pen: run coding agents in isolated containers, one per task.',
    '',
    'Usage: pen <command> [options]',
    '',
  ];
  if (commands.length > 0) {
    lines.push('Commands:', ...table(commands.map((c) => [c.usage, c.summary])), '');
  }
  lines.push('Options for every command:', ...table(globalHelp), '');
  return lines.join('\n');
}

export function commandHelpText(command: Command): string {
  const lines = [`Usage: pen ${command.usage}`, '', command.summary + '.'];
  if (command.details && command.details.length > 0) lines.push('', ...command.details);
  lines.push('', 'Options for every command:', ...table(globalHelp), '');
  return lines.join('\n');
}

/** Splits off the command name, allowing global flags before it. */
function splitCommand(argv: string[]): { before: string[]; name: string | undefined; rest: string[] } {
  const index = argv.findIndex((arg) => !arg.startsWith('-'));
  if (index === -1) return { before: argv, name: undefined, rest: [] };
  return { before: argv.slice(0, index), name: argv[index], rest: argv.slice(index + 1) };
}

function parse(args: string[], options: ParseArgsOptionsConfig) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

async function dispatch(argv: string[]): Promise<number> {
  const { before, name, rest } = splitCommand(argv);
  const leading = parse(before, globalOptions).values;
  if (leading.verbose) setVerbose(true);

  if (leading.version) {
    process.stdout.write(version() + '\n');
    return 0;
  }
  if (name === undefined) {
    process.stdout.write(helpText());
    return leading.help || argv.length === 0 ? 0 : 2;
  }
  if (name === 'help') {
    const target = rest[0] === undefined ? undefined : findCommand(rest[0]);
    process.stdout.write(target ? commandHelpText(target) : helpText());
    return 0;
  }

  const command = findCommand(name);
  if (!command) {
    throw new UsageError(`unknown command "${name}".`);
  }

  const parsed = parse(rest, { ...globalOptions, ...command.options });
  const values = parsed.values as Record<string, string | boolean | undefined>;
  if (values.verbose) setVerbose(true);
  if (leading.help || values.help) {
    process.stdout.write(commandHelpText(command));
    return 0;
  }
  if (values.version) {
    process.stdout.write(version() + '\n');
    return 0;
  }

  const { min, max } = command.positionals;
  if (parsed.positionals.length < min || parsed.positionals.length > max) {
    throw new UsageError(
      `wrong number of arguments for "pen ${command.name}".`,
      `Usage: pen ${command.usage}`,
    );
  }

  if (command.name !== 'prune') await autoPrune(parsed.positionals);
  const code = await command.run({ positionals: parsed.positionals, values });
  return code ?? 0;
}

/** Runs `pen` with the given arguments and returns the exit code. */
export async function main(argv: string[]): Promise<number> {
  setInvocation(argv);
  try {
    return await dispatch(argv);
  } catch (error) {
    if (error instanceof PenError) {
      process.stderr.write(redact(`pen: ${error.message}\n`));
      if (error.hint) process.stderr.write(redact(`${error.hint}\n`));
      if (!(error instanceof UsageError)) logEvent(`error: ${error.message}`);
      return error.exitCode;
    }
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    process.stderr.write(redact(`pen: unexpected error: ${message}\n`));
    process.stderr.write('This is a bug in pen. Please report it with the output above.\n');
    logEvent(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}
