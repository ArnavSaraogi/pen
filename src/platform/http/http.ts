import { PenError } from '../errors/index.js';
import { isVerbose } from '../verbosity/index.js';
import { hideTokens } from '../hide-tokens/index.js';
import type { HttpGetParams } from './types.js';

const TIMEOUT_MS = 30_000;

export const HTTP_STATUS = { Unauthorized: 401, Forbidden: 403, NotFound: 404 } as const;

export async function httpGet({ url, headers = {}, serviceName }: HttpGetParams): Promise<Response> {
    if (isVerbose()) process.stderr.write(`> GET ${url}\n`);
    let response: Response;
    try {
        response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
        const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : String(error);
        throw new PenError({
            message: `couldn't reach ${serviceName}: ${hideTokens(cause)}`,
            hint: 'Check the network connection, then try again.',
        });
    }
    if (isVerbose()) process.stderr.write(`< ${response.status} ${response.statusText}\n`);
    return response;
}
