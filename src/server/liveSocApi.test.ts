import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { handleLiveSocRequest, isValidLiveApiToken } from './liveSocApi';
import { handleVercelLiveSoc } from './vercelLiveSocHandler';
import type { FetchLike } from '../utils/wazuh';

const token = 'a-long-test-token-that-is-at-least-32-characters';
const configuredEnv = {
  WAZUH_API_ACCESS_TOKEN: token,
  WAZUH_INDEXER_URL: 'https://indexer.example.test',
  WAZUH_INDEXER_USERNAME: 'readonly',
  WAZUH_INDEXER_PASSWORD: 'not-a-real-password',
};

function assertSecurityHeaders(headers: Headers): void {
  assert.equal(headers.get('cache-control'), 'no-store, private');
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('referrer-policy'), 'no-referrer');
}

test('live API token requires a bearer token and constant-time comparison inputs', () => {
  assert.equal(isValidLiveApiToken(`Bearer ${token}`, token), true);
  assert.equal(isValidLiveApiToken(token, token), false);
  assert.equal(isValidLiveApiToken('Bearer wrong', token), false);
  assert.equal(isValidLiveApiToken(`Bearer ${token}`, 'short'), false);
  assert.equal(isValidLiveApiToken(null, token), false);
  assert.equal(isValidLiveApiToken('Bearer ', token), false);
});

test('live API token handles multi-byte UTF-8 inputs of equal UTF-16 length without throwing', () => {
  const expected = 'a'.repeat(32);
  const supplied = 'é'.repeat(32);
  assert.equal(supplied.length, expected.length);
  assert.equal(isValidLiveApiToken(`Bearer ${supplied}`, expected), false);
});

test('live API rejects methods other than GET and sends Allow header', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const response = await handleLiveSocRequest(
      new Request('https://example.test/api/live-soc/status', { method }),
      'status',
      { WAZUH_API_ACCESS_TOKEN: token }
    );
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET');
    assertSecurityHeaders(response.headers);
  }
});

test('live API is disabled when access token is missing or too short', async () => {
  for (const env of [{}, { WAZUH_API_ACCESS_TOKEN: 'too-short' }]) {
    const response = await handleLiveSocRequest(
      new Request('https://example.test/api/live-soc/status', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      'status',
      env
    );
    assert.equal(response.status, 503);
    assertSecurityHeaders(response.headers);
  }
});

test('live API rejects missing, invalid, and multi-byte bearer tokens with 401', async () => {
  const cases = [
    null,
    'Bearer invalid',
    token,
    `Bearer ${'é'.repeat(token.length)}`,
  ];
  for (const authorization of cases) {
    const response = await handleLiveSocRequest(
      new Request('https://example.test/api/live-soc/status', {
        headers: authorization ? { Authorization: authorization } : {},
      }),
      'status',
      { WAZUH_API_ACCESS_TOKEN: token }
    );
    assert.equal(response.status, 401);
    assertSecurityHeaders(response.headers);
  }
});

test('live API reports invalid Wazuh configuration without leaking details', async () => {
  const response = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/status', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    'status',
    {
      ...configuredEnv,
      WAZUH_INDEXER_URL: 'http://secret-host.internal',
    }
  );
  assert.equal(response.status, 503);
  assertSecurityHeaders(response.headers);
  const body = await response.json();
  assert.deepEqual(body, { error: 'Wazuh configuration is invalid.' });
});

test('live API reports an unconfigured Wazuh server without fake data', async () => {
  const response = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/status', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    'status',
    { WAZUH_API_ACCESS_TOKEN: token }
  );
  assert.equal(response.status, 200);
  assertSecurityHeaders(response.headers);
  assert.deepEqual(await response.json(), {
    mode: 'live',
    configured: false,
    connected: false,
    message: 'Wazuh is not configured.',
  });
});

test('live status returns connected state when Wazuh responds cleanly', async () => {
  const fetcher: FetchLike = async () =>
    new Response(JSON.stringify({ cluster_name: 'wazuh' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  const response = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/status', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    'status',
    configuredEnv,
    fetcher
  );
  assert.equal(response.status, 200);
  assertSecurityHeaders(response.headers);
  const body = await response.json() as { mode: string; configured: boolean; connected: boolean; checkedAt: string };
  assert.equal(body.mode, 'live');
  assert.equal(body.configured, true);
  assert.equal(body.connected, true);
  assert.ok(!Number.isNaN(Date.parse(body.checkedAt)));
});

test('live status returns 503 with sanitized error when Wazuh is unavailable', async () => {
  const fetcher: FetchLike = async () =>
    new Response('internal password=supersecret stack trace', { status: 403 });
  const response = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/status', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    'status',
    configuredEnv,
    fetcher
  );
  assert.equal(response.status, 503);
  assertSecurityHeaders(response.headers);
  const text = await response.text();
  assert.doesNotMatch(text, /supersecret|stack trace/);
  const body = JSON.parse(text) as { mode: string; configured: boolean; connected: boolean };
  assert.equal(body.mode, 'live');
  assert.equal(body.configured, true);
  assert.equal(body.connected, false);
});

test('live alerts endpoint strictly validates query parameters before querying Wazuh', async () => {
  let fetched = false;
  const fetcher: FetchLike = async () => {
    fetched = true;
    return new Response('{}');
  };
  const invalidQueries = [
    '?limit=0',
    '?limit=-1',
    '?limit=1000',
    '?limit=0x10',
    '?limit=%2025%20',
    '?limit=25.0',
    '?limit=abc',
    '?limit=',
    '?limit=10&limit=999',
    '?from=2026-01-01T00:00:00Z&from=2026-01-02T00:00:00Z',
    '?to=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z',
    '?from=not-a-timestamp',
    '?from=2026-12-23T12:00:00Z&to=2026-12-23T10:00:00Z',
  ];
  for (const query of invalidQueries) {
    const response = await handleLiveSocRequest(
      new Request(`https://example.test/api/live-soc/alerts${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      'alerts',
      configuredEnv,
      fetcher
    );
    assert.equal(response.status, 400, `Expected 400 for query ${query}`);
    assertSecurityHeaders(response.headers);
  }
  assert.equal(fetched, false);
});

test('live alerts strips fullLog and preserves genuine empty responses without mock fallback', async () => {
  const fetcherWithAlert: FetchLike = async () =>
    new Response(
      JSON.stringify({
        hits: {
          total: { value: 1 },
          hits: [{
            _id: 'wazuh-001',
            _source: {
              timestamp: '2026-12-23T10:00:00Z',
              agent: { id: '001', name: 'win-lab' },
              rule: { id: '100001', description: 'Sysmon process', level: 5 },
              full_log: 'SENSITIVE_USER_PATH_DATA',
            },
          }],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const alertRes = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/alerts?limit=10', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    'alerts',
    configuredEnv,
    fetcherWithAlert
  );
  assert.equal(alertRes.status, 200);
  assertSecurityHeaders(alertRes.headers);
  const alertText = await alertRes.text();
  assert.doesNotMatch(alertText, /SENSITIVE_USER_PATH_DATA|fullLog|full_log/);
  const alertBody = JSON.parse(alertText) as { source: string; returned: number; records: Array<{ id: string }> };
  assert.equal(alertBody.source, 'wazuh');
  assert.equal(alertBody.returned, 1);
  assert.equal(alertBody.records[0].id, 'wazuh-001');

  const emptyFetcher: FetchLike = async () =>
    new Response(JSON.stringify({ hits: { total: { value: 0 }, hits: [] } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  const emptyRes = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/alerts', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    'alerts',
    configuredEnv,
    emptyFetcher
  );
  assert.equal(emptyRes.status, 200);
  assert.deepEqual(await emptyRes.json(), {
    mode: 'live',
    source: 'wazuh',
    records: [],
    total: 0,
    returned: 0,
  });
});

test('Vercel Node handler adapts headers, handles proxy values, and returns protected responses', async () => {
  const headers = new Map<string, string>();
  let responseBody = '';
  const response = {
    statusCode: 0,
    setHeader(name: string, value: string) { headers.set(name.toLowerCase(), value); },
    end(body?: string) { responseBody = body || ''; },
  };
  await handleVercelLiveSoc(
    {
      method: 'GET',
      url: '/api/live-soc/status',
      headers: {
        'x-forwarded-host': 'example.test, proxy.internal',
        'x-forwarded-proto': 'https, http',
        authorization: `Bearer ${token}`,
      },
    },
    response,
    'status',
    {}
  );
  assert.equal(response.statusCode, 503);
  assert.match(responseBody, /not enabled/);
  assert.equal(headers.get('cache-control'), 'no-store, private');
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('referrer-policy'), 'no-referrer');
});

test('Vercel Node handler returns sanitized 400 on malformed request URL', async () => {
  const headers = new Map<string, string>();
  let responseBody = '';
  const response = {
    statusCode: 0,
    setHeader(name: string, value: string) { headers.set(name.toLowerCase(), value); },
    end(body?: string) { responseBody = body || ''; },
  };
  await handleVercelLiveSoc(
    {
      method: 'GET',
      url: '/api/live-soc/status',
      headers: {
        host: 'invalid host with spaces::bad',
      },
    },
    response,
    'status',
    { WAZUH_API_ACCESS_TOKEN: token }
  );
  assert.equal(response.statusCode, 400);
  assert.match(responseBody, /Malformed request URL/);
  assert.equal(headers.get('cache-control'), 'no-store, private');
});

test('Live SOC console never persists tokens in browser storage or uses VITE_ secrets', () => {
  const consoleSource = readFileSync(
    resolve(process.cwd(), 'src/components/live/LiveSocConsole.tsx'),
    'utf8'
  );
  assert.doesNotMatch(consoleSource, /localStorage|sessionStorage|document\.cookie/);
  assert.doesNotMatch(consoleSource, /import\.meta\.env\.VITE_.*WAZUH/i);
  assert.doesNotMatch(consoleSource, /mockSocData|mockIncidentsData|mockDetectionRules/);
});

test('vercel.json configures SPA security headers without overriding /api/ no-referrer policy', () => {
  const config = JSON.parse(
    readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8')
  ) as { headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
  assert.ok(Array.isArray(config.headers) && config.headers.length > 0);
  const spaRule = config.headers[0];
  assert.equal(spaRule.source, '/((?!api/).*)');
  const headerMap = new Map(spaRule.headers.map((entry) => [entry.key.toLowerCase(), entry.value]));
  assert.equal(headerMap.get('x-content-type-options'), 'nosniff');
  assert.equal(headerMap.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(headerMap.get('x-frame-options'), 'DENY');
  assert.equal(headerMap.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  assert.match(headerMap.get('content-security-policy') || '', /default-src 'self'/);
  assert.match(headerMap.get('content-security-policy') || '', /frame-ancestors 'none'/);
});
