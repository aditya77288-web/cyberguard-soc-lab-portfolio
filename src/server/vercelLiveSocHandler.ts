import { handleLiveSocRequest, type LiveSocRoute } from './liveSocApi.js';

export interface NodeRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
}

export interface NodeResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

function firstHeaderValue(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim();
  return first ? first : null;
}

function sendJsonError(res: NodeResponse, statusCode: number, error: string): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.end(JSON.stringify({ error }));
}

export async function handleVercelLiveSoc(
  req: NodeRequest,
  res: NodeResponse,
  route: LiveSocRoute,
  environment?: Record<string, string | undefined>
): Promise<void> {
  const headers = new Headers();
  for (const [name, raw] of Object.entries(req.headers || {})) {
    try {
      if (typeof raw === 'string') headers.set(name, raw);
      else if (Array.isArray(raw)) headers.set(name, raw.join(', '));
    } catch {
      sendJsonError(res, 400, 'Malformed request headers.');
      return;
    }
  }

  const rawHost =
    firstHeaderValue(headers.get('x-forwarded-host')) ||
    firstHeaderValue(headers.get('host')) ||
    'localhost';
  const rawProto = firstHeaderValue(headers.get('x-forwarded-proto'))?.toLowerCase();
  const protocol = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';

  let requestUrl: URL;
  try {
    requestUrl = new URL(req.url || '/', `${protocol}://${rawHost}`);
    if (requestUrl.protocol !== 'http:' && requestUrl.protocol !== 'https:') {
      throw new Error('Unsupported protocol.');
    }
  } catch {
    sendJsonError(res, 400, 'Malformed request URL.');
    return;
  }

  const request = new Request(requestUrl, {
    method: req.method || 'GET',
    headers,
  });

  const response = await handleLiveSocRequest(request, route, environment);
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(await response.text());
}
