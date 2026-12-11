import fs from 'fs';
import path from 'path';
import {
  createDefaultKeywordConfig,
  validateKeywordConfigPayload,
  type KeywordDiscoveryConfig,
} from '../../utils/discoveryKeywords.ts';

const WORKSPACE_ROOT = path.resolve(process.cwd());
const DEFAULT_STORE_PATH = path.resolve(WORKSPACE_ROOT, 'data', 'discovery-keywords.json');

let activeStorePath = DEFAULT_STORE_PATH;
let memoryConfigCache: KeywordDiscoveryConfig | null = null;

function resolveConfinedPath(candidatePath: string): string {
  const resolved = path.resolve(candidatePath);
  const rootPrefix = WORKSPACE_ROOT.endsWith(path.sep) ? WORKSPACE_ROOT : `${WORKSPACE_ROOT}${path.sep}`;
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(rootPrefix)) {
    throw new Error('Keyword configuration path must stay within workspace root.');
  }
  return resolved;
}

export function setKeywordConfigStorePathForTests(customPath?: string): void {
  activeStorePath = customPath ? resolveConfinedPath(customPath) : DEFAULT_STORE_PATH;
  memoryConfigCache = null;
}

export function resetKeywordConfigMemoryForTests(): void {
  memoryConfigCache = null;
}

export function loadDiscoveryKeywordConfig(): KeywordDiscoveryConfig {
  if (memoryConfigCache) {
    return memoryConfigCache;
  }

  try {
    if (fs.existsSync(activeStorePath)) {
      const raw = fs.readFileSync(activeStorePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      const validation = validateKeywordConfigPayload(parsed, createDefaultKeywordConfig());
      if (validation.valid && validation.config) {
        const persisted = parsed as Partial<KeywordDiscoveryConfig>;
        const hydrated: KeywordDiscoveryConfig = {
          ...validation.config,
          version: typeof persisted.version === 'number' ? persisted.version : validation.config.version,
          updatedAt:
            typeof persisted.updatedAt === 'string' && persisted.updatedAt
              ? persisted.updatedAt
              : validation.config.updatedAt,
          updatedBy:
            typeof persisted.updatedBy === 'string' && persisted.updatedBy
              ? persisted.updatedBy
              : undefined,
        };
        memoryConfigCache = hydrated;
        return hydrated;
      }
    }
  } catch {
    // Fall back safely to defaults if persisted JSON is unreadable
  }

  const defaults = createDefaultKeywordConfig();
  memoryConfigCache = defaults;
  return defaults;
}

export function saveDiscoveryKeywordConfig(
  payload: unknown,
  updatedBy?: string,
): { ok: true; config: KeywordDiscoveryConfig } | { ok: false; error: string } {
  const current = loadDiscoveryKeywordConfig();
  const validation = validateKeywordConfigPayload(payload, current);
  if (!validation.valid || !validation.config) {
    return {
      ok: false,
      error: validation.error || 'Invalid keyword configuration payload.',
    };
  }

  const nextConfig: KeywordDiscoveryConfig = {
    ...validation.config,
    updatedBy: updatedBy ? updatedBy.slice(0, 120) : 'admin',
  };

  try {
    const dir = path.dirname(activeStorePath);
    fs.mkdirSync(dir, { recursive: true });
    const tempPath = `${activeStorePath}.tmp-${process.pid}`;
    fs.writeFileSync(tempPath, `${JSON.stringify(nextConfig, null, 2)}\n`, 'utf8');
    fs.renameSync(tempPath, activeStorePath);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to persist keyword configuration.',
    };
  }

  memoryConfigCache = nextConfig;
  return { ok: true, config: nextConfig };
}

export function resetDiscoveryKeywordConfig(updatedBy?: string): KeywordDiscoveryConfig {
  const defaults = createDefaultKeywordConfig();
  const nextConfig: KeywordDiscoveryConfig = {
    ...defaults,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy ? updatedBy.slice(0, 120) : 'admin-reset',
  };

  try {
    const dir = path.dirname(activeStorePath);
    fs.mkdirSync(dir, { recursive: true });
    const tempPath = `${activeStorePath}.tmp-${process.pid}`;
    fs.writeFileSync(tempPath, `${JSON.stringify(nextConfig, null, 2)}\n`, 'utf8');
    fs.renameSync(tempPath, activeStorePath);
  } catch {
    // Still return defaults cleanly
  }

  memoryConfigCache = nextConfig;
  return nextConfig;
}
