import { AppControlWorkspace, type AppControlWorkspaceProps } from './AppControlWorkspace';
import { AppViewportStage, type AppViewportStageProps } from './AppViewportStage';
import { WorkbenchAppBar, type WorkbenchAppBarProps } from '../components/WorkbenchAppBar';
import { WorkbenchProfilerDrawer } from '../components/WorkbenchProfilerDrawer';
import { WorkbenchStatusStrip } from '../components/WorkbenchStatusStrip';
import { CommandPalette, type CommandPaletteItem } from '../components/CommandPalette';
import { WorkbenchOnboarding } from '../components/WorkbenchOnboarding';
import { PerformanceHud } from '../components/PerformanceHud';
import type { RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';
import type { GpuPassProfileReport } from '../diagnostics/gpuPassProfiler';
import type { BackendMode, VolumeFaceApertureMode, VolumeQuality } from '../types';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';

export interface AppShellProps {
  viewport: AppViewportStageProps;
  controls: AppControlWorkspaceProps;
  appBar: WorkbenchAppBarProps;
  statusStrip: {
    backend: BackendMode;
    metricsStore: RuntimeMetricsStore;
    simulationQuality: number;
    phase: string;
    emissionEnabled?: boolean;
    faceApertureRequested?: VolumeFaceApertureMode;
  };
  onboarding?: {
    open: boolean;
    onDismiss: () => void;
  };
  commandPalette: {
    open: boolean;
    commands: readonly CommandPaletteItem[];
    onClose: () => void;
  };
  profilerDrawer: {
    open: boolean;
    onClose: () => void;
    audienceMode: WorkbenchAudienceMode;
    backend: BackendMode;
    quality: VolumeQuality;
    metricsStore: RuntimeMetricsStore;
    phase: string;
    scenarioKey: string;
    scenarioLabel: string;
    createDebugSnapshot: () => AgentDebugSnapshot;
    captureGpuPassProfile?: (options?: { sampleCount?: number }) => Promise<GpuPassProfileReport>;
  };
}

/** Pure composition boundary: orchestration remains in App, presentation does not. */
export function AppShell({
  viewport,
  controls,
  appBar,
  statusStrip,
  commandPalette,
  profilerDrawer,
  onboarding,
}: AppShellProps) {
  return (
    <main
      className="app-shell"
      data-drawer={profilerDrawer.open ? 'open' : 'closed'}
      data-audience={appBar.audienceMode}
      data-density={appBar.density}
    >
      <WorkbenchAppBar {...appBar} />
      <div className="app-shell__body">
        <AppViewportStage {...viewport} />
        <AppControlWorkspace {...controls} />
      </div>
      <WorkbenchStatusStrip
        backend={statusStrip.backend}
        metricsStore={statusStrip.metricsStore}
        simulationQuality={statusStrip.simulationQuality}
        phase={statusStrip.phase}
        emissionEnabled={statusStrip.emissionEnabled}
        faceApertureRequested={statusStrip.faceApertureRequested}
      />
      {onboarding?.open && (
        <WorkbenchOnboarding onDismiss={onboarding.onDismiss} />
      )}
      <WorkbenchProfilerDrawer open={profilerDrawer.open} onClose={profilerDrawer.onClose}>
        {profilerDrawer.audienceMode === 'creation' ? (
          <PerformanceHud
            backend={profilerDrawer.backend}
            quality={profilerDrawer.quality}
            metricsStore={profilerDrawer.metricsStore}
            phase={profilerDrawer.phase}
            scenarioKey={profilerDrawer.scenarioKey}
            scenarioLabel={profilerDrawer.scenarioLabel}
            detailPlacement="drawer"
            hideSummary
            onCreateAgentDebugSnapshot={profilerDrawer.createDebugSnapshot}
            onCaptureGpuPassProfile={profilerDrawer.captureGpuPassProfile}
            onDownloadSnapshot={() => window.__FLAME_LAB_TEST_API__?.downloadPerformanceSnapshot()}
          />
        ) : null}
      </WorkbenchProfilerDrawer>
      <CommandPalette
        open={commandPalette.open}
        commands={commandPalette.commands}
        onClose={commandPalette.onClose}
      />
    </main>
  );
}
