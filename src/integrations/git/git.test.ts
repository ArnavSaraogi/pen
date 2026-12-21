import { describe, expect, it } from 'vitest';
import { credentialEnvironment } from './git.js';

describe('git credentials', () => {
    it('come from the environment, with the token only in GH_TOKEN', () => {
        const environment = credentialEnvironment({ token: 'ghp_secretvalue' });
        const withToken = Object.entries(environment).filter(([, value]) => value.includes('ghp_secretvalue'));
        expect(withToken.map(([key]) => key)).toEqual(['GH_TOKEN']);
        expect(environment.GIT_CONFIG_VALUE_1).toContain('$GH_TOKEN');
    });

    it('pass more settings the same way', () => {
        const environment = credentialEnvironment({
            token: undefined,
            extraSettings: [{ key: 'user.name', value: 'Pen Test' }],
        });
        expect(environment.GIT_CONFIG_COUNT).toBe('3');
        expect(environment.GIT_CONFIG_KEY_2).toBe('user.name');
        expect(environment.GIT_CONFIG_VALUE_2).toBe('Pen Test');
        expect(environment.GH_TOKEN).toBeUndefined();
    });
});
