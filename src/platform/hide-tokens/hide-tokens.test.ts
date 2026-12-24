import { describe, expect, it } from 'vitest';
import { HIDDEN_TOKEN, addTokenToHide, hideTokens } from './hide-tokens.js';

const token = 'not-a-real-token-0123456789abcdef';
addTokenToHide(token);

describe('hideTokens', () => {
    it('hides registered tokens wherever they appear', () => {
        expect(hideTokens(`a ${token} b ${token}`)).toBe(`a ${HIDDEN_TOKEN} b ${HIDDEN_TOKEN}`);
    });

    it('hides anything shaped like a GitHub or Anthropic token, registered or not', () => {
        const shapes = ['ghp_' + 'a'.repeat(36), 'github_pat_' + 'B1_'.repeat(25), 'sk-ant-oat01-' + 'x-Y_'.repeat(20)];
        for (const shape of shapes) expect(hideTokens(`token=${shape} end`)).toBe(`token=${HIDDEN_TOKEN} end`);
    });

    it('hides each line of a token with several lines', () => {
        addTokenToHide('first-line-of-key\nsecond-line-of-key\n');
        expect(hideTokens('log: second-line-of-key')).toBe(`log: ${HIDDEN_TOKEN}`);
    });

    it("ignores values too short to be tokens, so it doesn't hide ordinary words", () => {
        addTokenToHide('abc');
        expect(hideTokens('abc')).toBe('abc');
    });
});
