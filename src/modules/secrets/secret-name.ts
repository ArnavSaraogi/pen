import * as claude from '../../integrations/claude/index.js';
import * as github from '../../integrations/github/index.js';
import { PenError, UsageError } from '../../platform/errors/index.js';

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

const PEN_TOKENS: readonly string[] = [github.TOKEN_VARIABLE, ...claude.TOKEN_NAMES];

const CLAUDE_SETTING = /^(ANTHROPIC|CLAUDE)_/;

const PEN_SETTING = /^(PATH|HOME|DOCKER_HOST|DOCKER_CONTEXT|DOCKER_CONFIG|GIT_CONFIG_.*)$/;

export function isPenToken(name: string): boolean {
    return PEN_TOKENS.includes(name);
}

export function checkIsNotPenToken(name: string): void {
    if (!isPenToken(name)) return;
    throw new PenError({ message: `${name} is one of pen's own tokens.`, hint: 'Run `pen setup` to change it.' });
}

export function checkNewSecretName(name: string): void {
    if (!VARIABLE_NAME.test(name)) {
        throw new UsageError({
            message: "that isn't a name for a secret: use letters, digits and _, and don't start with a digit.",
            hint: 'For example: `pen secrets set STRIPE_API_KEY`. pen then asks for the value.',
        });
    }
    if (CLAUDE_SETTING.test(name)) {
        throw new PenError({
            message: `${name} would change how ${claude.NAME} itself runs in your pens.`,
            hint: `For a key your app uses, pick another name, like MYAPP_${name}. To change ${claude.NAME}'s token, run \`pen setup\`.`,
        });
    }
    checkIsNotPenToken(name);
    if (PEN_SETTING.test(name)) {
        throw new PenError({ message: `${name} would break pen's own commands.`, hint: 'Pick another name.' });
    }
}
