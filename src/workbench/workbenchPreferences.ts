/**
 * Session-local workbench chrome preferences (no GPU state, no scene data).
 */

export type WorkbenchAudienceMode = 'creation' | 'lab';
export type WorkbenchDensity = 'compact' | 'comfortable';

export interface WorkbenchPreferences {
  audienceMode: WorkbenchAudienceMode;
  profilerDrawerOpen: boolean;
  onboardingDismissed: boolean;
  density: WorkbenchDensity;
  debugLegendVisible: boolean;
}

const STORAGE_KEY = 'flame-lab-workbench-preferences-v1';

const DEFAULTS: WorkbenchPreferences = {
  audienceMode: 'creation',
  profilerDrawerOpen: false,
  onboardingDismissed: false,
  density: 'compact',
  debugLegendVisible: true,
};

function isDensity(value: unknown): value is WorkbenchDensity {
  return value === 'compact' || value === 'comfortable';
}

function isAudienceMode(value: unknown): value is WorkbenchAudienceMode {
  return value === 'creation' || value === 'lab';
}

export function loadWorkbenchPreferences(): WorkbenchPreferences {
  if (typeof window === 'undefined') return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<WorkbenchPreferences>;
    return {
      audienceMode: isAudienceMode(parsed.audienceMode) ? parsed.audienceMode : DEFAULTS.audienceMode,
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
