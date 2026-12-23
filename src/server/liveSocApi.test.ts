import test from 'node:test';
import assert from 'node:assert/strict';
import { handleLiveSocRequest, isValidLiveApiToken } from '../server/liveSocApi';

const token = 'a-long-test-token-that-is-at-least-32-characters';

test('live API token requires a bearer token and constant-time comparison inputs', () => {
  assert.equal(isValidLiveApiToken(`Bearer ${token}`, token), true);
  assert.equal(isValidLiveApiToken(token, token), false);
  assert.equal(isValidLiveApiToken('Bearer wrong', token), false);
  assert.equal(isValidLiveApiToken(`Bearer ${token}`, 'short'), false);
});

test('live API rejects methods other than GET', async () => {
  const response = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/status', { method: 'POST' }),
    'status',
    { WAZUH_API_ACCESS_TOKEN: token }
  );
  assert.equal(response.status, 405);
});

test('live API is disabled when access token is not configured', async () => {
  const response = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/status', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    'status',
    {}
  );
  assert.equal(response.status, 503);
});

test('live API rejects missing and invalid bearer tokens', async () => {
  for (const authorization of [null, 'Bearer invalid']) {
    const response = await handleLiveSocRequest(
      new Request('https://example.test/api/live-soc/status', {
        headers: authorization ? { Authorization: authorization } : {},
      }),
      'status',
      { WAZUH_API_ACCESS_TOKEN: token }
    );
    assert.equal(response.status, 401);
  }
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
  assert.deepEqual(await response.json(), {
    mode: 'live',
    configured: false,
    connected: false,
    message: 'Wazuh is not configured.',
  });
});

test('live alerts endpoint validates page size before querying Wazuh', async () => {
  const response = await handleLiveSocRequest(
    new Request('https://example.test/api/live-soc/alerts?limit=1000', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    'alerts',
    {
      WAZUH_API_ACCESS_TOKEN: token,
      WAZUH_INDEXER_URL: 'https://indexer.example.test',
      WAZUH_INDEXER_USERNAME: 'readonly',
      WAZUH_INDEXER_PASSWORD: 'not-a-real-password',
    }
  );
  assert.equal(response.status, 400);
});
