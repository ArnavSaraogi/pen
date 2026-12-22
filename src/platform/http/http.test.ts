import { afterEach, expect, it, vi } from 'vitest';
import { PenError } from '../errors/index.js';
import { httpGet } from './http.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

it('httpGet says which service it could not reach, and why', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed', { cause: new Error('ENOTFOUND') })));
    const failure = httpGet({ url: 'https://example.test/x', serviceName: 'Example' });
    await expect(failure).rejects.toBeInstanceOf(PenError);
    await expect(failure).rejects.toThrow('Example: ENOTFOUND');
});
