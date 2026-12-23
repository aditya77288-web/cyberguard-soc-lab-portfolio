import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadWazuhConfig,
  WazuhIndexerClient,
  WazuhUnavailableError,
  type FetchLike,
} from './wazuh';

const validEnv = {
  WAZUH_INDEXER_URL: 'https://indexer.example.test',
  WAZUH_INDEXER_USERNAME: 'readonly-user',
  WAZUH_INDEXER_PASSWORD: 'not-a-real-secret',
};

test('Wazuh remains unconfigured when no credentials are supplied', () => {
  assert.equal(loadWazuhConfig({}), null);
});

test('Wazuh config requires all connection settings together', () => {
  assert.throws(() => loadWazuhConfig({ WAZUH_INDEXER_URL: validEnv.WAZUH_INDEXER_URL }), /incomplete/);
});

test('Wazuh config rejects HTTP and URL credentials', () => {
  assert.throws(() => loadWazuhConfig({ ...validEnv, WAZUH_INDEXER_URL: 'http://indexer.example.test' }), /HTTPS/);
  assert.throws(() => loadWazuhConfig({ ...validEnv, WAZUH_INDEXER_URL: 'https://user:pass@indexer.example.test' }), /without credentials/);
});

test('Wazuh config validates index and timeout', () => {
  assert.throws(() => loadWazuhConfig({ ...validEnv, WAZUH_ALERT_INDEX: 'wazuh-alerts-*/_search' }), /unsupported characters/);
  assert.throws(() => loadWazuhConfig({ ...validEnv, WAZUH_ALERT_INDEX: 'wazuh-..alerts' }), /unsupported characters/);
  assert.throws(() => loadWazuhConfig({ ...validEnv, WAZUH_TIMEOUT_MS: '50' }), /between 1000 and 30000/);
  assert.throws(() => loadWazuhConfig({ ...validEnv, WAZUH_TIMEOUT_MS: '0x1000' }), /between 1000 and 30000/);
  assert.throws(() => loadWazuhConfig({ ...validEnv, WAZUH_TIMEOUT_MS: ' 5000 ' }), /between 1000 and 30000/);
  assert.throws(() => loadWazuhConfig({ ...validEnv, WAZUH_INDEXER_URL: 'not-a-url' }), /valid HTTPS origin/);
});

test('alerts are normalized, page size is capped, redirects refused, and full_log excluded from query', async () => {
  const config = loadWazuhConfig(validEnv)!;
  let requestBody: Record<string, unknown> | undefined;
  let requestInit: RequestInit | undefined;
  const fetcher: FetchLike = async (_input, init) => {
    requestInit = init;
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      hits: {
        total: { value: 1 },
        hits: [{
          _id: 'alert-123',
          _source: {
            timestamp: '2026-12-23T10:00:00Z',
            agent: { id: '001', name: 'lab-windows' },
            rule: { id: '100001', description: 'Test alert', level: 7, mitre: { id: ['T1059'] } },
            data: { win: { system: { eventID: '1', channel: 'Microsoft-Windows-Sysmon/Operational' } } },
            full_log: 'Benign test process',
          },
        }],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const page = await new WazuhIndexerClient(config, fetcher).getAlerts({ limit: 999 });
  assert.equal(requestInit?.redirect, 'error');
  assert.equal(requestBody?.size, 100);
  assert.deepEqual(requestBody?._source, { excludes: ['full_log'] });
  assert.equal(page.total, 1);
  assert.equal(page.records[0].source, 'wazuh');
  assert.equal(page.records[0].agentName, 'lab-windows');
  assert.equal(page.records[0].eventId, '1');
  assert.deepEqual(page.records[0].mitreIds, ['T1059']);
});

test('connection failures are sanitized and never expose upstream details', async () => {
  const config = loadWazuhConfig(validEnv)!;
  const fetcher: FetchLike = async () => new Response('sensitive upstream detail', { status: 401 });
  await assert.rejects(
    () => new WazuhIndexerClient(config, fetcher).checkConnection(),
    (error: unknown) => error instanceof WazuhUnavailableError && !error.message.includes('sensitive')
  );
});

test('invalid time ranges are rejected before network access', async () => {
  const config = loadWazuhConfig(validEnv)!;
  let called = false;
  const fetcher: FetchLike = async () => {
    called = true;
    return new Response('{}');
  };
  await assert.rejects(
    () => new WazuhIndexerClient(config, fetcher).getAlerts({ from: 'not-a-date' }),
    /Invalid from timestamp/
  );
  assert.equal(called, false);
});

test('non-JSON upstream responses and timeouts map to sanitized WazuhUnavailableError', async () => {
  const config = loadWazuhConfig(validEnv)!;
  const htmlFetcher: FetchLike = async () =>
    new Response('<html>502 Bad Gateway</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });
  await assert.rejects(
    () => new WazuhIndexerClient(config, htmlFetcher).checkConnection(),
    (error: unknown) => error instanceof WazuhUnavailableError && /invalid JSON/.test(error.message)
  );
  await assert.rejects(
    () => new WazuhIndexerClient(config, htmlFetcher).getAlerts(),
    (error: unknown) => error instanceof WazuhUnavailableError && /invalid JSON/.test(error.message)
  );

  const timeoutFetcher: FetchLike = async () => {
    const err = new Error('aborted');
    err.name = 'AbortError';
    throw err;
  };
  await assert.rejects(
    () => new WazuhIndexerClient(config, timeoutFetcher).checkConnection(),
    (error: unknown) => error instanceof WazuhUnavailableError && /timed out/.test(error.message)
  );
});
