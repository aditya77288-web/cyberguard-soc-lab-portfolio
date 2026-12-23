import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';

type LiveAlert = {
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
};

type LiveStatus = {
  configured: boolean;
  connected: boolean;
  checkedAt?: string;
  message?: string;
};

type AlertsResponse = {
  records: LiveAlert[];
  total: number;
  returned: number;
};

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isLiveAlert(value: unknown): value is LiveAlert {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    record.source === 'wazuh' &&
    isNullableString(record.timestamp) &&
    isNullableString(record.agentId) &&
    isNullableString(record.agentName) &&
    isNullableString(record.ruleId) &&
    isNullableString(record.ruleDescription) &&
    (record.ruleLevel === null || (typeof record.ruleLevel === 'number' && Number.isFinite(record.ruleLevel))) &&
    isNullableString(record.eventId) &&
    isNullableString(record.channel) &&
    Array.isArray(record.mitreIds) &&
    record.mitreIds.every((id) => typeof id === 'string')
  );
}

function isLiveStatus(value: unknown): value is LiveStatus {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.configured === 'boolean' &&
    typeof record.connected === 'boolean' &&
    (record.checkedAt === undefined || typeof record.checkedAt === 'string') &&
    (record.message === undefined || typeof record.message === 'string')
  );
}

async function readJsonSafely<T>(response: Response): Promise<(T & { error?: string; message?: string }) | null> {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return null;
  }
  try {
    return (await response.json()) as T & { error?: string; message?: string };
  } catch {
    return null;
  }
}

export const LiveSocConsole: React.FC = () => {
  const [accessToken, setAccessToken] = useState('');
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const abortInFlight = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  useEffect(() => abortInFlight, [abortInFlight]);

  const clearSession = useCallback(() => {
    abortInFlight();
    setLoading(false);
    setAccessToken('');
    setStatus(null);
    setAlerts([]);
    setTotal(0);
    setError('');
    setLastUpdated(null);
  }, [abortInFlight]);

  const refresh = useCallback(async () => {
    const trimmedToken = accessToken.trim();
    if (trimmedToken.length < 32) {
      setError('Enter the Live SOC access token configured in the server environment (minimum 32 characters).');
      return;
    }

    abortInFlight();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    setStatus(null);
    setAlerts([]);
    setTotal(0);

    try {
      const headers = { Authorization: `Bearer ${trimmedToken}` };
      const statusResponse = await fetch('/api/live-soc/status', {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });
      const statusBody = await readJsonSafely<LiveStatus>(statusResponse);
      if (!statusResponse.ok) {
        if (isLiveStatus(statusBody)) {
          setStatus(statusBody);
        }
        const fallbackMessage =
          statusResponse.status === 401
            ? 'Unauthorized: the provided access token was rejected by the Live SOC API.'
            : 'Live SOC status request failed. Verify the API deployment and server configuration.';
        throw new Error(statusBody?.error || statusBody?.message || fallbackMessage);
      }
      if (!isLiveStatus(statusBody)) {
        throw new Error('Live SOC API returned an invalid status payload.');
      }

      setStatus(statusBody);
      if (!statusBody.configured || !statusBody.connected) {
        setLastUpdated(statusBody.checkedAt || null);
        setError(statusBody.message || 'Wazuh is not connected. No simulated records are shown in Live SOC Mode.');
        return;
      }

      const alertsResponse = await fetch('/api/live-soc/alerts?limit=50', {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });
      const alertsBody = await readJsonSafely<AlertsResponse>(alertsResponse);
      if (!alertsResponse.ok) {
        throw new Error(alertsBody?.error || 'Could not retrieve Wazuh alerts.');
      }
      if (!alertsBody || !Array.isArray(alertsBody.records)) {
        throw new Error('Wazuh alerts endpoint returned an invalid response payload.');
      }

      const validAlerts = alertsBody.records.filter(isLiveAlert);
      setAlerts(validAlerts);
      setTotal(
        typeof alertsBody.total === 'number' && Number.isFinite(alertsBody.total)
          ? alertsBody.total
          : validAlerts.length
      );
      setLastUpdated(new Date().toISOString());
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') {
        return;
      }
      setAlerts([]);
      setTotal(0);
      setLastUpdated(null);
      setError(cause instanceof Error ? cause.message : 'Unable to connect to the Live SOC API.');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, [accessToken, abortInFlight]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void refresh();
  };

  const connected = status?.configured === true && status.connected === true;

  return (
    <section className="space-y-6" aria-labelledby="live-soc-title">
      <div className="flex flex-col gap-3 border-b border-[#CDCFC2] pb-5 dark:border-[#3A443A] sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#A9492D] dark:text-[#E27A54]">Live telemetry / read-only</p>
          <h2 id="live-soc-title" className="mt-2 text-2xl font-semibold tracking-tight">Wazuh Live SOC</h2>
          <p className="mt-1 max-w-2xl text-sm text-[#58635A] dark:text-[#A8B09F]">This view displays only records returned by your configured Wazuh Indexer. It never substitutes simulation fixtures.</p>
        </div>
        <div
          role="status"
          aria-live="polite"
          className={`inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${connected ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'}`}
        >
          <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {connected ? 'Wazuh connected' : status?.configured === false ? 'Wazuh unconfigured' : 'Not connected'}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(240px,0.7fr)]">
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-[#CDCFC2] bg-[#F2F0E6] p-5 dark:border-[#3A443A] dark:bg-[#171E18]"
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="h-4 w-4 text-[#A9492D] dark:text-[#E27A54]" />
            Secure connection
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#58635A] dark:text-[#A8B09F]">
            Enter the access token configured as WAZUH_API_ACCESS_TOKEN in your deployment environment. It stays in this page&apos;s memory only and is not saved to browser storage.
          </p>
          <label htmlFor="wazuh-access-token" className="mt-4 block text-xs font-medium">
            Live SOC API access token
          </label>
          <input
            id="wazuh-access-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={accessToken}
            onChange={(event) => setAccessToken(event.target.value)}
            placeholder="Paste your server-configured token"
            className="mt-2 w-full rounded-lg border border-[#CDCFC2] bg-white px-3 py-2.5 font-mono text-xs text-[#1C241F] outline-none focus:border-[#A9492D] focus:ring-2 focus:ring-[#A9492D]/20 dark:border-[#3A443A] dark:bg-[#0D120F] dark:text-[#F0EFE6] dark:focus:border-[#E27A54]"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={loading || accessToken.trim().length < 32}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1C241F] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#354238] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#C3D579] dark:text-[#111713] dark:hover:bg-[#d1e58c]"
            >
              {loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
              {loading ? 'Checking…' : 'Connect / Refresh'}
            </button>
            <button
              type="button"
              onClick={clearSession}
              className="rounded-lg border border-[#CDCFC2] px-4 py-2.5 text-xs font-medium text-[#58635A] hover:bg-[#E5E2D8] dark:border-[#3A443A] dark:text-[#A8B09F] dark:hover:bg-[#252C24]"
            >
              Clear session
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-[#CDCFC2] bg-[#F2F0E6] p-5 dark:border-[#3A443A] dark:bg-[#171E18]">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#798074] dark:text-[#808A7C]">Connection details</p>
          <div className="mt-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-3"><span className="text-[#58635A] dark:text-[#A8B09F]">API configured</span><strong>{status ? (status.configured ? 'Yes' : 'No') : 'Unknown'}</strong></div>
            <div className="flex items-center justify-between gap-3"><span className="text-[#58635A] dark:text-[#A8B09F]">Indexer status</span><strong>{status ? (status.connected ? 'Connected' : 'Unavailable') : 'Not checked'}</strong></div>
            <div className="flex items-center justify-between gap-3"><span className="text-[#58635A] dark:text-[#A8B09F]">Last checked</span><strong className="text-right">{lastUpdated ? new Date(lastUpdated).toLocaleString() : '—'}</strong></div>
            <div className="flex items-center justify-between gap-3"><span className="text-[#58635A] dark:text-[#A8B09F]">Data source</span><strong>Wazuh Indexer</strong></div>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-[#CDCFC2] p-4 dark:border-[#3A443A]"><p className="text-[10px] uppercase tracking-wider text-[#798074]">Retrieved alerts</p><p className="mt-2 text-2xl font-semibold tabular-nums">{alerts.length}</p></div>
        <div className="rounded-lg border border-[#CDCFC2] p-4 dark:border-[#3A443A]"><p className="text-[10px] uppercase tracking-wider text-[#798074]">Total matching</p><p className="mt-2 text-2xl font-semibold tabular-nums">{total}</p></div>
        <div className="col-span-2 rounded-lg border border-[#CDCFC2] p-4 dark:border-[#3A443A] sm:col-span-1"><p className="text-[10px] uppercase tracking-wider text-[#798074]">Mode</p><p className="mt-2 text-sm font-semibold">Live / read-only</p></div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#CDCFC2] dark:border-[#3A443A]">
        <div className="flex items-center justify-between gap-3 border-b border-[#CDCFC2] bg-[#F2F0E6] px-4 py-3 dark:border-[#3A443A] dark:bg-[#171E18]">
          <div><h3 className="text-sm font-semibold">Wazuh alerts</h3><p className="mt-0.5 text-[10px] text-[#798074]">Up to 50 latest indexed alerts · no local demo fixtures</p></div>
          <span className="font-mono text-[10px] text-[#798074]">SOURCE / WAZUH</span>
        </div>
        {!connected || alerts.length === 0 ? (
          <div className="flex min-h-40 flex-col items-center justify-center gap-2 bg-[#F2F0E6] px-6 text-center dark:bg-[#111713]">
            {connected ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <WifiOff className="h-5 w-5 text-[#798074]" />}
            <p className="text-xs font-medium">{connected ? 'No alerts returned by Wazuh.' : 'No live records available.'}</p>
            <p className="max-w-md text-[10px] text-[#798074]">{connected ? 'The indexer connection is active, but this query returned no matching alert records.' : 'Connect to a configured Wazuh deployment to display genuine telemetry. Synthetic records are intentionally not shown here.'}</p>
          </div>
        ) : (
          <div className="divide-y divide-[#CDCFC2] dark:divide-[#3A443A]">
            {alerts.map((alert) => (
              <article key={alert.id} className="bg-[#F2F0E6] p-4 dark:bg-[#111713]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0"><p className="break-words text-xs font-semibold">{alert.ruleDescription || 'Wazuh alert'}</p><p className="mt-1 font-mono text-[10px] text-[#798074]">{alert.id} · Rule {alert.ruleId || '—'}</p></div>
                  <span className="rounded border border-[#A9492D]/30 px-2 py-1 font-mono text-[10px] text-[#A9492D] dark:text-[#E27A54]">LEVEL {alert.ruleLevel ?? '—'}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[10px] text-[#58635A] dark:text-[#A8B09F]">
                  <span>Host: {alert.agentName || '—'}</span><span>Agent: {alert.agentId || '—'}</span><span>Event ID: {alert.eventId || '—'}</span><span>Channel: {alert.channel || '—'}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#798074]"><span>MITRE: {alert.mitreIds.length ? alert.mitreIds.join(', ') : 'Not mapped'}</span><time>{alert.timestamp ? new Date(alert.timestamp).toLocaleString() : 'Timestamp unavailable'}</time></div>
              </article>
            ))}
          </div>
        )}
      </div>
      <p className="text-[10px] leading-relaxed text-[#798074]">Read-only integration. No endpoint isolation, process termination, firewall changes, or other response actions are available from this view.</p>
    </section>
  );
};
