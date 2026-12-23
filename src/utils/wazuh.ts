import { Buffer } from 'node:buffer';

export interface WazuhConfig {
  baseUrl: string;
  username: string;
  password: string;
  alertIndex: string;
  timeoutMs: number;
}

export interface WazuhAlert {
  id: string;
  source: 'wazuh';
  timestamp: string | null;
  agentId: string | null;
  agentName: string | null;
  ruleId: string | null;
  ruleDescription: string | null;
  ruleLevel: number | null;
  eventId: string | null;
  channel: string | null;
  mitreIds: string[];
  fullLog: string | null;
}

export interface WazuhAlertPage {
  records: WazuhAlert[];
  total: number;
  returned: number;
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export class WazuhUnavailableError extends Error {
  constructor(message = 'Wazuh is unavailable.') {
    super(message);
    this.name = 'WazuhUnavailableError';
  }
}

const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_PAGE_SIZE = 100;
const INDEX_PATTERN = /^[a-z0-9][a-z0-9._*-]{0,127}$/i;
const STRICT_UINT_PATTERN = /^[0-9]+$/;

export function loadWazuhConfig(
  env: Record<string, string | undefined>
): WazuhConfig | null {
  const url = env.WAZUH_INDEXER_URL?.trim();
  const username = env.WAZUH_INDEXER_USERNAME?.trim();
  const password = env.WAZUH_INDEXER_PASSWORD;

  if (!url && !username && !password) return null;
  if (!url || !username || !password) {
    throw new Error('Wazuh configuration is incomplete. Set URL, username, and password together.');
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('WAZUH_INDEXER_URL must be a valid HTTPS origin URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('WAZUH_INDEXER_URL must use HTTPS.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('WAZUH_INDEXER_URL must be an HTTPS origin without credentials, path, query, or fragment.');
  }

  const alertIndex = env.WAZUH_ALERT_INDEX?.trim() || 'wazuh-alerts-*';
  if (!INDEX_PATTERN.test(alertIndex) || alertIndex.includes('..')) {
    throw new Error('WAZUH_ALERT_INDEX contains unsupported characters.');
  }

  const rawTimeout = env.WAZUH_TIMEOUT_MS;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (rawTimeout !== undefined && rawTimeout !== '') {
    if (!STRICT_UINT_PATTERN.test(rawTimeout)) {
      throw new Error('WAZUH_TIMEOUT_MS must be an integer between 1000 and 30000.');
    }
    timeoutMs = Number(rawTimeout);
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 30_000) {
    throw new Error('WAZUH_TIMEOUT_MS must be an integer between 1000 and 30000.');
  }

  return { baseUrl: parsed.origin, username, password, alertIndex, timeoutMs };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeAlert(hit: unknown): WazuhAlert | null {
  const item = asRecord(hit);
  const source = asRecord(item._source);
  const rule = asRecord(source.rule);
  const agent = asRecord(source.agent);
  const data = asRecord(source.data);
  const win = asRecord(data.win);
  const system = asRecord(win.system);
  const mitre = asRecord(rule.mitre);
  const rawMitre = Array.isArray(mitre.id) ? mitre.id : mitre.id ? [mitre.id] : [];
  const mitreIds = rawMitre.filter((id): id is string => typeof id === 'string');

  const id = asString(item._id);
  if (!id) return null;

  const timestamp = asString(source.timestamp);
  return {
    id,
    source: 'wazuh',
    timestamp: timestamp && !Number.isNaN(Date.parse(timestamp))
      ? new Date(timestamp).toISOString()
      : null,
    agentId: asString(agent.id),
    agentName: asString(agent.name),
    ruleId: asString(rule.id),
    ruleDescription: asString(rule.description),
    ruleLevel: asNumber(rule.level),
    eventId: asString(system.eventID) || (typeof system.eventID === 'number' ? String(system.eventID) : null),
    channel: asString(system.channel),
    mitreIds,
    fullLog: asString(source.full_log),
  };
}

function getTotal(total: unknown): number {
  if (typeof total === 'number' && Number.isFinite(total)) return total;
  return asNumber(asRecord(total).value) ?? 0;
}

export class WazuhIndexerClient {
  constructor(
    private readonly config: WazuhConfig,
    private readonly fetcher: FetchLike = fetch
  ) {}

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    const authorization = `Basic ${Buffer.from(
      `${this.config.username}:${this.config.password}`,
      'utf8'
    ).toString('base64')}`;

    try {
      const response = await this.fetcher(new URL(path, this.config.baseUrl), {
        ...init,
        // Refuse redirects so Basic Auth headers are never forwarded to another host or scheme.
        redirect: 'error',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          Authorization: authorization,
          ...init.headers,
        },
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new WazuhUnavailableError('Wazuh authentication or authorization failed.');
        }
        throw new WazuhUnavailableError(`Wazuh returned HTTP ${response.status}.`);
      }
      return response;
    } catch (error) {
      if (error instanceof WazuhUnavailableError) throw error;
      throw new WazuhUnavailableError(
        error instanceof Error && error.name === 'AbortError'
          ? 'Wazuh request timed out.'
          : 'Could not connect to Wazuh.'
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async parseJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new WazuhUnavailableError('Wazuh returned an invalid JSON response.');
    }
  }

  async checkConnection(): Promise<{ connected: true; checkedAt: string }> {
    const response = await this.request('/');
    await this.parseJson(response);
    return { connected: true, checkedAt: new Date().toISOString() };
  }

  async getAlerts(options: {
    from?: string;
    to?: string;
    limit?: number;
  } = {}): Promise<WazuhAlertPage> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 25), 1), MAX_PAGE_SIZE);
    const range: Record<string, string> = {};
    if (options.from) {
      if (Number.isNaN(Date.parse(options.from))) throw new Error('Invalid from timestamp.');
      range.gte = new Date(options.from).toISOString();
    }
    if (options.to) {
      if (Number.isNaN(Date.parse(options.to))) throw new Error('Invalid to timestamp.');
      range.lte = new Date(options.to).toISOString();
    }
    if (range.gte && range.lte && range.gte > range.lte) {
      throw new Error('The from timestamp must be earlier than or equal to to.');
    }

    const query = Object.keys(range).length
      ? { range: { timestamp: range } }
      : { match_all: {} };
    const response = await this.request(
      `/${encodeURIComponent(this.config.alertIndex)}/_search`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          size: limit,
          // Exclude raw full_log at the indexer query layer so PII never leaves Wazuh.
          _source: { excludes: ['full_log'] },
          sort: [{ timestamp: { order: 'desc', unmapped_type: 'date' } }],
          query,
          track_total_hits: true,
        }),
      }
    );

    const payload = asRecord(await this.parseJson(response));
    const hits = asRecord(payload.hits);
    const hitList = Array.isArray(hits.hits) ? hits.hits : [];
    const records = hitList.map(normalizeAlert).filter((item): item is WazuhAlert => item !== null);
    return {
      records,
      total: getTotal(hits.total),
      returned: records.length,
    };
  }
}
