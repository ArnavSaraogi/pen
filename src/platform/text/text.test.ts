import { describe, expect, it } from 'vitest';
import { formatCount } from './text.js';

describe('counts', () => {
    it.each([
        [0, '0 files'],
        [1, '1 file'],
        [2, '2 files'],
    ])('%i is %s', (count, text) => {
        expect(formatCount({ count, noun: 'file' })).toBe(text);
    });
});
