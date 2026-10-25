/** Query wins; the development preference is deliberately outside scene v1. */
export type EngineId = 'tsl' | 'wasm';
export const ENGINE_PREFERENCE = 'flame-core:engine';

export function selectEngine(search: string, development = false, preference?: () => string | null): EngineId {
  const query = new URLSearchParams(search).get('engine');
  if (query !== null) return query === 'wasm' ? 'wasm' : 'tsl';
  if (development) {
    try { if (preference?.() === 'wasm') return 'wasm'; } catch { /* Private storage: TSL default. */ }
  }
  return 'tsl';
}
