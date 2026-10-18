/**
 * Session-local workbench chrome preferences (no GPU state, no scene data).
 */

export type WorkbenchAudienceMode = 'creation' | 'lab';
export type WorkbenchDensity = 'compact' | 'comfortable';

export interface WorkbenchPreferences {
  expertMode: boolean;
  audienceMode: WorkbenchAudienceMode;
  profilerDrawerOpen: boolean;
  onboardingDismissed: boolean;
  density: WorkbenchDensity;
  debugLegendVisible: boolean;
}

const STORAGE_KEY = 'flame-lab-workbench-preferences-v1';
const WELCOME_KEY = 'flame-lab-welcome-seen-v1';

/** The welcome is a UI path; campaign/default-scene entry points stay explicit. */
export function volumeWelcomeSuppressed(search: string): boolean {
  const query = new URLSearchParams(search);
  return [...query.keys()].some(key => key === 'quality' || /campaign|campagne|baseline|autorun/i.test(key));
}

export function hasSeenVolumeWelcome(): boolean {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(WELCOME_KEY) === '1'; }
  catch { return false; }
}

export function markVolumeWelcomeSeen(): void {
  try { if (typeof window !== 'undefined') window.localStorage.setItem(WELCOME_KEY, '1'); }
  catch { /* Private mode: this visit still owns its one-shot welcome. */ }
}

const DEFAULTS: WorkbenchPreferences = {
  expertMode: false,
  audienceMode: 'creation',
  profilerDrawerOpen: false,
  onboardingDismissed: false,
  density: 'compact',
  debugLegendVisible: true,
};

function isDensity(value: unknown): value is WorkbenchDensity {
  return value === 'compact' || value === 'comfortable';
}

export function loadWorkbenchPreferences(): WorkbenchPreferences {
  if (typeof window === 'undefined') return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<WorkbenchPreferences>;
    // Preserve an explicit legacy Labo choice; fresh/corrupt preferences are Simple.
    const expertMode = parsed.expertMode === undefined
      ? parsed.audienceMode === 'lab' : parsed.expertMode === true;
    return {
      expertMode,
      audienceMode: expertMode ? 'lab' : 'creation',
      profilerDrawerOpen: typeof parsed.profilerDrawerOpen === 'boolean'
        ? parsed.profilerDrawerOpen
        : DEFAULTS.profilerDrawerOpen,
      onboardingDismissed: typeof parsed.onboardingDismissed === 'boolean'
        ? parsed.onboardingDismissed
        : DEFAULTS.onboardingDismissed,
      density: isDensity(parsed.density) ? parsed.density : DEFAULTS.density,
      debugLegendVisible: typeof parsed.debugLegendVisible === 'boolean'
        ? parsed.debugLegendVisible
        : DEFAULTS.debugLegendVisible,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveWorkbenchPreferences(prefs: WorkbenchPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Quota or private mode — preferences stay in-memory only.
  }
}
