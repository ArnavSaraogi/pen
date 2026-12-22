import * as claude from '../../integrations/claude/index.js';
import * as github from '../../integrations/github/index.js';
import { UsageError, type PenError } from '../../platform/errors/index.js';
import { ProgramMissingError } from '../../platform/run-program/index.js';
import { CLAUDE_TOKEN_HELP, GITHUB_TOKEN_HELP } from '../secrets/index.js';

/** What to do about an error, for the ones that don't know pen's commands. */
export function findErrorHint(error: PenError): string | undefined {
    if (error.hint !== undefined) return error.hint;
    if (error instanceof github.TokenRefusedError) return GITHUB_TOKEN_HELP;
    if (error instanceof claude.TokenRefusedError) return CLAUDE_TOKEN_HELP;
    if (error instanceof ProgramMissingError) return 'Run `pen doctor` to check everything pen needs.';
    if (error instanceof UsageError) return 'Run `pen --help` to see the commands and their options.';
    return undefined;
}
