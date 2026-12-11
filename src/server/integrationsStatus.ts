import { isStrictOfficialGovUrl } from './discovery/processor.ts';

export type OptionalIntegrationId = 'ncs' | 'api_setu' | 'data_gov_in';

export interface OptionalIntegrationState {
  id: OptionalIntegrationId;
  name: string;
  available: boolean;
  configuredUrl?: string;
  reason: string;
}

export interface OptionalIntegrationsSummary {
  ncs: OptionalIntegrationState;
  apiSetu: OptionalIntegrationState;
  dataGovIn: OptionalIntegrationState;
}

const PLACEHOLDER_CREDENTIAL_PATTERN =
  /^(my[_-]?.*|your[_-]?.*|placeholder.*|dummy.*|sample.*|test[-_]?key.*|changeme.*|replace[-_]?me.*|none|null|undefined|n\/a|xxx+)$/i;

export function isValidOptionalCredential(value: string | undefined): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length < 4) return false;
  if (PLACEHOLDER_CREDENTIAL_PATTERN.test(trimmed)) return false;
  return true;
}

export function isValidNcsFeedUrl(rawUrl: string | undefined): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || !isStrictOfficialGovUrl(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    // Never treat myScheme hosts as an NCS feed
    if (host === 'myscheme.gov.in' || host.endsWith('.myscheme.gov.in')) {
      return false;
    }
    // Reject bare portal homepages (e.g. https://www.ncs.gov.in/) to avoid HTML homepage scraping
    const hasSpecificFeedPath = parsed.pathname.length > 1 && parsed.pathname !== '/';
    const hasQuery = parsed.search.length > 1;
    return hasSpecificFeedPath || hasQuery;
  } catch {
    return false;
  }
}

export function getOptionalIntegrationsStatus(
  env: Record<string, string | undefined> = process.env,
): OptionalIntegrationsSummary {
  // 1. National Career Service (NCS) — runs ONLY when a valid official .gov.in/.nic.in feed URL is configured
  const rawNcsUrl = (env.NCS_ANNOUNCEMENTS_FEED_URL || '').trim();
  const ncsValid = isValidNcsFeedUrl(rawNcsUrl);
  const ncs: OptionalIntegrationState = {
    id: 'ncs',
    name: 'National Career Service (NCS)',
    available: ncsValid,
    ...(ncsValid ? { configuredUrl: rawNcsUrl } : {}),
    reason: ncsValid
      ? 'Official NCS feed URL configured.'
      : rawNcsUrl
        ? 'Optional NCS integration disabled: NCS_ANNOUNCEMENTS_FEED_URL is not a valid official .gov.in/.nic.in feed URL.'
        : 'Optional NCS integration disabled: no official feed URL configured (HTML scraping disabled).',
  };

  // 2. API Setu / myScheme — disabled unless explicitly enabled with non-placeholder key & valid official URL
  const apiSetuFlag = (env.API_SETU_ENABLED || '').trim().toLowerCase() === 'true';
  const apiSetuEndpoint = (env.API_SETU_ENDPOINT_URL || '').trim();
  const apiSetuKey = env.API_SETU_API_KEY;
  const apiSetuKeyValid = isValidOptionalCredential(apiSetuKey);
  const apiSetuEndpointValid = isStrictOfficialGovUrl(apiSetuEndpoint);
  const apiSetuReady = apiSetuFlag && apiSetuKeyValid && apiSetuEndpointValid;

  let apiSetuReason = 'API Setu authorized gateway configured.';
  if (!apiSetuFlag) {
    apiSetuReason =
      'Optional API Setu integration disabled (API_SETU_ENABLED is false; using Supabase & public government feeds).';
  } else if (!apiSetuKeyValid || !apiSetuEndpointValid) {
    apiSetuReason =
      'Optional API Setu integration disabled: credentials or official .gov.in/.nic.in endpoint URL missing/invalid.';
  }

  const apiSetu: OptionalIntegrationState = {
    id: 'api_setu',
    name: 'API Setu / myScheme',
    available: apiSetuReady,
    ...(apiSetuReady ? { configuredUrl: apiSetuEndpoint } : {}),
    reason: apiSetuReason,
  };

  // 3. data.gov.in OGD API — disabled unless non-placeholder DATA_GOV_IN_API_KEY is configured
  const dataGovReady = isValidOptionalCredential(env.DATA_GOV_IN_API_KEY);
  const dataGovIn: OptionalIntegrationState = {
    id: 'data_gov_in',
    name: 'data.gov.in (OGD API)',
    available: dataGovReady,
    reason: dataGovReady
      ? 'Optional data.gov.in API key configured.'
      : 'Optional data.gov.in OGD API integration disabled: API key not configured (manual GODL CSV/JSON upload and public ministry sources remain active).',
  };

  return { ncs, apiSetu, dataGovIn };
}

export function logUnavailableOptionalIntegrations(
  env: Record<string, string | undefined> = process.env,
  warnFn: (message: string) => void = console.warn,
): string[] {
  const status = getOptionalIntegrationsStatus(env);
  const warnings: string[] = [];

  for (const item of [status.ncs, status.apiSetu, status.dataGovIn]) {
    if (!item.available) {
      const msg = `[JanSathi AI][Optional Integration Unavailable] ${item.name}: ${item.reason}`;
      warnings.push(msg);
      warnFn(msg);
    }
  }

  return warnings;
}
