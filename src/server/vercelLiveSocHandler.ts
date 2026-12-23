import { handleLiveSocRequest, type LiveSocRoute } from './liveSocApi.js';

interface NodeRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
}
interface NodeResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

export async function handleVercelLiveSoc(
  req: NodeRequest,
  res: NodeResponse,
  route: LiveSocRoute
): Promise<void> {
  const headers = new Headers();
  for (const [name, raw] of Object.entries(req.headers || {})) {
    if (typeof raw === 'string') headers.set(name, raw);
    else if (Array.isArray(raw)) headers.set(name, raw.join(', '));
  }
  const host = headers.get('x-forwarded-host') || headers.get('host') || 'localhost';
  const protocol = headers.get('x-forwarded-proto') || 'https';
  const request = new Request(new URL(req.url || '/', `${protocol}://${host}`), {
    method: req.method || 'GET',
    headers,
  });
  const response = await handleLiveSocRequest(request, route);
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(await response.text());
}
