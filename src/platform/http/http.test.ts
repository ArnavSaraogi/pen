import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenError } from '../errors/index.js';
import { Verbosity, setVerbosity } from '../verbosity/index.js';
import { httpGet } from './http.js';

let stderr = '';
beforeEach(() => {
    stderr = '';
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        stderr += String(chunk);
        return true;
    });
});
afterEach(() => {
    setVerbosity(Verbosity.Quiet);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('httpGet', () => {
    it('returns the response for any HTTP status, and shows the request with --verbose', async () => {
        vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 404, statusText: 'Not Found' })));
        setVerbosity(Verbosity.Verbose);
        const response = await httpGet({ url: 'https://example.test/x', serviceName: 'Example' });
        expect(response.status).toBe(404);
        expect(stderr).toBe('> GET https://example.test/x\n< 404 Not Found\n');
    });

    it('says who it could not reach, and what to check', async () => {
        vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed', { cause: new Error('ENOTFOUND') })));
        const failure = httpGet({ url: 'https://example.test/x', serviceName: 'Example' });
        await expect(failure).rejects.toBeInstanceOf(PenError);
        await expect(failure).rejects.toThrow("couldn't reach Example: ENOTFOUND");
    });
});
