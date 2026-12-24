import { describe, expect, it } from 'vitest';
import { PenError } from '../../platform/errors/index.js';
import { checkNewSecretName } from './secret-name.js';

describe('names for new secrets', () => {
    it.each(['STRIPE_API_KEY', 'TF_VAR_password', '_KEY2', 'MYAPP_ANTHROPIC_API_KEY', 'DOCKER_HUB_TOKEN'])(
        'can be %s',
        (name) => {
            expect(() => {
                checkNewSecretName(name);
            }).not.toThrow();
        },
    );

    it.each([
        '',
        'my-key',
        '2FA_KEY',
        'GH_TOKEN',
        'CLAUDE_CODE_OAUTH_TOKEN',
        'ANTHROPIC_API_KEY',
        'ANTHROPIC_AUTH_TOKEN',
        'PATH',
        'HOME',
        'DOCKER_HOST',
        'GIT_CONFIG_COUNT',
    ])("can't be %j", (name) => {
        expect(() => {
            checkNewSecretName(name);
        }).toThrow(PenError);
    });

    it("aren't repeated in the error when they hold a value", () => {
        expect(() => {
            checkNewSecretName('STRIPE_API_KEY=typed-value-321');
        }).not.toThrow(/typed-value/);
    });
});
