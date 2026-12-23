import { type Ref, onMounted, ref, shallowRef, watch } from 'vue';
import type { DohProvider } from '../../demo/doh.ts';

type Runtime = typeof import('../../demo/runtime.ts');

let loading: Promise<Runtime> | undefined;

/** Loads mailpeek (and its browser shims) on the client only, once for every demo on the page. */
export function loadRuntime(): Promise<Runtime> {
  loading ??= import('../../demo/runtime.ts').catch((e: unknown) => {
    loading = undefined;
    throw e;
  });
  return loading;
}

/** The runtime module once loaded in the browser; `null` during SSR and while loading. */
export function useRuntime(): { runtime: Ref<Runtime | null>; error: Ref<string | null> } {
  const runtime = shallowRef<Runtime | null>(null);
  const error = ref<string | null>(null);
  onMounted(() => {
    loadRuntime().then(
      (r) => (runtime.value = r),
      (e: unknown) => (error.value = `Could not load the demo: ${e instanceof Error ? e.message : String(e)}`),
    );
  });
  return { runtime, error };
}

const STORAGE_KEY = 'mailpeek-demo-doh';
const provider = ref<DohProvider>('cloudflare');
let restored = false;

/** DNS-over-HTTPS provider shared by every demo, remembered in localStorage. */
export function useDohProvider(): Ref<DohProvider> {
  onMounted(() => {
    if (restored) return;
    restored = true;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'cloudflare' || saved === 'google') provider.value = saved;
    } catch {
      // Storage can be disabled (privacy mode); the default provider is fine.
    }
    watch(provider, (value) => {
      try {
        localStorage.setItem(STORAGE_KEY, value);
      } catch {
        // Not persisted when storage is unavailable; the choice still applies to this page.
      }
    });
  });
  return provider;
}

/** Turns anything thrown into a message for the UI. */
export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
