import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { env } from 'node:process';
import {
  loadWazuhConfig,
  WazuhIndexerClient,
  WazuhUnavailableError,
  type FetchLike,
} from '../utils/wazuh.js';

const MIN_TOKEN_LENGTH = 32;
const STRICT_UINT_PATTERN = /^[0-9]+$/;

export type LiveSocRoute = 'status' | 'alerts';

function json(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...extraHeaders,
    },
  });
}

export function isValidLiveApiToken(
  authorization: string | null,
  expectedToken: string | undefined
): boolean {
  if (!expectedToken || expectedToken.length < MIN_TOKEN_LENGTH) return false;
  if (!authorization?.startsWith('Bearer ')) return false;

  const supplied = authorization.slice(7);
  if (!supplied) return false;

  // Compare UTF-8 byte lengths before timingSafeEqual to avoid RangeError on multi-byte inputs.
  const suppliedBuffer = Buffer.from(supplied, 'utf8');
  const expectedBuffer = Buffer.from(expectedToken, 'utf8');
  if (suppliedBuffer.length !== expectedBuffer.length) return false;

  return timingSafeEqual(suppliedBuffer, expectedBuffer);
}

function readSingleQueryParam(
  params: URLSearchParams,
  name: string
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  const values = params.getAll(name);
  if (values.length > 1) {
    return { ok: false, error: `Duplicate ${name} query parameter is not allowed.` };
  }
  const value = values[0];
  return { ok: true, value: value === undefined || value === '' ? undefined : value };
}

export async function handleLiveSocRequest(
  request: Request,
  route: LiveSocRoute,
  environment: Record<string, string | undefined> = env,
  fetcher?: FetchLike
): Promise<Response> {
  if (request.method !== 'GET') {
    return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
  }

  const accessToken = environment.WAZUH_API_ACCESS_TOKEN;
  if (!accessToken || accessToken.length < MIN_TOKEN_LENGTH) {
    return json({ error: 'Live SOC API is not enabled on this deployment.' }, 503);
  }
  if (!isValidLiveApiToken(request.headers.get('authorization'), accessToken)) {
    return json({ error: 'Unauthorized.' }, 401);
  }

  let config;
  try {
    config = loadWazuhConfig(environment);
  } catch {
    return json({ error: 'Wazuh configuration is invalid.' }, 503);
  }

  if (!config) {
    return json({
      mode: 'live',
      configured: false,
      connected: false,
      message: 'Wazuh is not configured.',
    }, 200);
  }

  const client = new WazuhIndexerClient(config, fetcher);
  if (route === 'status') {
    try {
      const status = await client.checkConnection();
      return json({
        mode: 'live',
        configured: true,
        connected: true,
        checkedAt: status.checkedAt,
      });
    } catch (error) {
      if (error instanceof WazuhUnavailableError) {
        return json({
          mode: 'live',
          configured: true,
          connected: false,
          message: error.message,
        }, 503);
      }
      return json({ error: 'Unable to check Wazuh status.' }, 503);
    }
  }

  const url = new URL(request.url);
  const fromParam = readSingleQueryParam(url.searchParams, 'from');
  if (!fromParam.ok) return json({ error: fromParam.error }, 400);
  const toParam = readSingleQueryParam(url.searchParams, 'to');
  if (!toParam.ok) return json({ error: toParam.error }, 400);

  const rawLimits = url.searchParams.getAll('limit');
  if (rawLimits.length > 1) {
    return json({ error: 'Duplicate limit query parameter is not allowed.' }, 400);
  }
  const rawLimit = rawLimits[0];
  let limit = 25;
  if (rawLimit !== undefined) {
    if (!STRICT_UINT_PATTERN.test(rawLimit)) {
      return json({ error: 'limit must be an integer between 1 and 100.' }, 400);
    }
    limit = Number(rawLimit);
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return json({ error: 'limit must be an integer between 1 and 100.' }, 400);
  }

  try {
    const page = await client.getAlerts({
      from: fromParam.value,
      to: toParam.value,
      limit,
    });
    // Raw log content may contain usernames, paths, or other personal data.
    // Keep it out of the public API response until an explicit redaction policy exists.
    return json({
      mode: 'live',
      source: 'wazuh',
      ...page,
      records: page.records.map(({ fullLog: _fullLog, ...record }) => record),
    });
  } catch (error) {
    if (error instanceof Error && /timestamp/.test(error.message)) {
      return json({ error: error.message }, 400);
    }
    if (error instanceof WazuhUnavailableError) {
      return json({ error: error.message }, 503);
    }
    return json({ error: 'Unable to retrieve Wazuh alerts.' }, 503);
  }
}
