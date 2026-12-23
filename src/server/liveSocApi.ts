import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { env } from 'node:process';
import {
  loadWazuhConfig,
  WazuhIndexerClient,
  WazuhUnavailableError,
} from '../utils/wazuh.js';

const MIN_TOKEN_LENGTH = 32;

export type LiveSocRoute = 'status' | 'alerts';

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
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
  if (!supplied || supplied.length !== expectedToken.length) return false;

  return timingSafeEqual(
    Buffer.from(supplied, 'utf8'),
    Buffer.from(expectedToken, 'utf8')
  );
}

export async function handleLiveSocRequest(
  request: Request,
  route: LiveSocRoute,
  environment: Record<string, string | undefined> = env
): Promise<Response> {
  if (request.method !== 'GET') {
    return json({ error: 'Method not allowed.' }, 405);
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

  const client = new WazuhIndexerClient(config);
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
  const from = url.searchParams.get('from') || undefined;
  const to = url.searchParams.get('to') || undefined;
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null ? 25 : Number(rawLimit);

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return json({ error: 'limit must be an integer between 1 and 100.' }, 400);
  }

  try {
    const page = await client.getAlerts({ from, to, limit });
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
