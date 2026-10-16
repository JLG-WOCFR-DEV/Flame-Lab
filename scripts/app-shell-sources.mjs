/**
 * Static integration checks inspect the App entry point and every focused
 * shell/controller introduced by the App extraction. The explicit list keeps
 * those checks meaningful when presentation and browser automation move out
 * of the root component.
 */
export const APP_SHELL_SOURCE_PATHS = Object.freeze([
  'src/App.tsx',
  'src/app-shell/AppShell.tsx',
  'src/app-shell/AppViewportStage.tsx',
  'src/app-shell/AppControlWorkspace.tsx',
  'src/app-shell/volumePanelActionGroups.ts',
  'src/app-shell/appRuntimeDefaults.ts',
  'src/app-shell/buildAppShellProps.ts',
  'src/app-shell/workshopTransition.ts',
  'src/hooks/useVolumeOperationController.ts',
  'src/hooks/useDiagnosticAutorun.ts',
  'src/hooks/useFlameLabAppAutomation.ts',
  'src/hooks/usePerformanceScenario.ts',
  'src/hooks/useWorkbenchChrome.ts',
  'src/hooks/useVolumeWelcome.ts',
  'src/workbench/workbenchPreferences.ts',
  'src/components/WorkbenchAppBar.tsx',
  'src/components/WorkbenchAppBarOverflow.tsx',
  'src/components/WorkbenchProfilerDrawer.tsx',
  'src/components/CommandPalette.tsx',
]);

export function readAppShellSources(read) {
  return APP_SHELL_SOURCE_PATHS.map((path) => read(path)).join('\n');
}

export async function readAppShellSourcesAsync(read) {
  return (await Promise.all(APP_SHELL_SOURCE_PATHS.map((path) => read(path)))).join('\n');
}
