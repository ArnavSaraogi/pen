import { describe, expect, it } from 'vitest';
import { credentialEnvironment } from './git.js';

describe('git credentials', () => {
    it('come from the environment, with the token only in GH_TOKEN', () => {
        const environment = credentialEnvironment({ token: 'ghp_secretvalue' });
        const withToken = Object.entries(environment).filter(([, value]) => value.includes('ghp_secretvalue'));
        expect(withToken.map(([key]) => key)).toEqual(['GH_TOKEN']);
        expect(environment.GIT_CONFIG_VALUE_1).toContain('$GH_TOKEN');
    });
});
