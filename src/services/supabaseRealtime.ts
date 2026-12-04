import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';

interface PublicSupabaseConfig {
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
}

let cachedClientPromise: Promise<SupabaseClient | null> | null = null;
let channelCounter = 0;

async function fetchPublicSupabaseClient(): Promise<SupabaseClient | null> {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL
      ? String(import.meta.env.VITE_SUPABASE_URL).trim()
      : '';
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY
      ? String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY).trim()
      : '';

  let supabaseUrl = envUrl || null;
  let supabasePublishableKey = envKey || null;

  if (!supabaseUrl || !supabasePublishableKey) {
    try {
      const res = await fetch('/api/config/public');
      if (res.ok) {
        const data = (await res.json()) as Partial<PublicSupabaseConfig> & { ok?: boolean };
        if (data.supabaseUrl && data.supabasePublishableKey) {
          supabaseUrl = data.supabaseUrl;
          supabasePublishableKey = data.supabasePublishableKey;
        }
      }
    } catch {
      return null;
    }
  }

  if (!supabaseUrl || !supabasePublishableKey) {
    return null;
  }

  try {
    return createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 4,
        },
      },
    });
  } catch {
    return null;
  }
}

export function getRealtimeSupabaseClient(): Promise<SupabaseClient | null> {
  if (!cachedClientPromise) {
    cachedClientPromise = fetchPublicSupabaseClient();
  }
  return cachedClientPromise;
}

/**
 * Subscribes to Supabase Postgres Realtime changes on `public.opportunities`.
 * Debounces rapid bursts and fails silently if Realtime replication is not enabled,
 * so existing API polling, loading, error, and retry states remain unaffected.
 */
export function subscribeToOpportunitiesRealtime(
  onOpportunityChange: () => void,
  debounceMs = 450,
): () => void {
  let disposed = false;
  let activeClient: SupabaseClient | null = null;
  let activeChannel: RealtimeChannel | null = null;
  let debounceTimer: number | null = null;

  const scheduleRefresh = () => {
    if (disposed) return;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (!disposed) {
        onOpportunityChange();
      }
    }, debounceMs);
  };

  void getRealtimeSupabaseClient().then((client) => {
    if (disposed || !client) return;
    activeClient = client;
    channelCounter += 1;
    const channelName = `jansathi-opportunities-live-${channelCounter}`;

    try {
      activeChannel = client
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'opportunities',
          },
          () => {
            scheduleRefresh();
          },
        )
        .subscribe();
    } catch {
      // Realtime optional; UI continues working via API fetch & manual refresh
    }
  });

  return () => {
    disposed = true;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (activeClient && activeChannel) {
      try {
        void activeClient.removeChannel(activeChannel);
      } catch {
        // ignore cleanup error
      }
    }
  };
}
