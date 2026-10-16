import { lazy, Suspense } from 'react';
import { AppControlWorkspace, type AppControlWorkspaceProps } from './AppControlWorkspace';
import { AppViewportStage, type AppViewportStageProps } from './AppViewportStage';
import { WorkbenchAppBar, type WorkbenchAppBarProps } from '../components/WorkbenchAppBar';
import { WorkbenchProfilerDrawer } from '../components/WorkbenchProfilerDrawer';
import { WorkbenchStatusStrip } from '../components/WorkbenchStatusStrip';
import { CommandPalette, type CommandPaletteItem } from '../components/CommandPalette';
import { WorkbenchOnboarding } from '../components/WorkbenchOnboarding';
import { SceneBundleImportDialog, SceneImportFocusReturn } from '../components/SceneBundleImportDialog';
import type { RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';
import type { GpuPassProfileReport } from '../diagnostics/gpuPassProfiler';
import type { BackendMode, VolumeControls, VolumeFaceApertureMode, VolumeQuality } from '../types';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';
import type { VolumeRealismResolution } from '../interactions/realism';
import type { LookImageComparisonController } from '../hooks/useLookImageComparison';

const WorkbenchHelpDialog = lazy(async () => {
  const module = await import('../components/WorkbenchHelpDialog');
  return { default: module.WorkbenchHelpDialog };
});

const LookImageComparisonDialog = lazy(async () => {
  const module = await import('../components/LookImageComparisonDialog');
  return { default: module.LookImageComparisonDialog };
});

const TakeComparisonDialog = lazy(async () => {
  const module = await import('../components/TakeComparisonDialog');
  return { default: module.TakeComparisonDialog };
});

const PerformanceHud = lazy(async () => {
  const module = await import('../components/PerformanceHud');
  return { default: module.PerformanceHud };
});

function AppComparisonDialogs({ lookImageComparison }: { lookImageComparison: LookImageComparisonController }) {
  return <>
      {lookImageComparison.takes.open && <Suspense fallback={null}><TakeComparisonDialog controller={lookImageComparison.takes} /></Suspense>}
      {(lookImageComparison.open || lookImageComparison.error) && (
        <Suspense fallback={null}>
          <LookImageComparisonDialog
            open={lookImageComparison.open}
            error={lookImageComparison.error}
            result={lookImageComparison.result}
            onClose={lookImageComparison.close}
            onDownloadPngs={lookImageComparison.downloadPngs}
            onDownloadSidecar={lookImageComparison.downloadSidecar}
          />
        </Suspense>
      )}
  </>;
}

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
    realism?: VolumeRealismResolution;
    volumeQuality?: VolumeQuality;
    gpuCostControls?: Pick<
      VolumeControls,
      'raySteps' | 'renderScale' | 'pressureIterations' | 'simulationQuality' | 'temporalDenoise' | 'denoise' | 'bloom'
    >;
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
  help: {
    open: boolean;
    onClose: () => void;
    onReplayOnboarding: () => void;
    onReplayWelcome?: () => void;
  };
  lookImageComparison: LookImageComparisonController;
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
  help,
  lookImageComparison,
  profilerDrawer,
  onboarding,
}: AppShellProps) {
  return (
    <main
      className="app-shell"
      data-drawer={profilerDrawer.open ? 'open' : 'closed'}
      data-audience={appBar.audienceMode}
      data-density={appBar.density}
      data-presentation={appBar.presentationActive ? 'true' : 'false'}
      data-liquid-mode={!appBar.isVolume && viewport.planarLabMode === 'liquid' ? 'true' : 'false'}
    >
      <WorkbenchAppBar {...appBar} />
      <div className="app-shell__body">
        <AppViewportStage {...viewport} />
        <AppControlWorkspace {...controls} />
      </div>
      <WorkbenchProfilerDrawer open={profilerDrawer.open && !appBar.presentationActive} onClose={profilerDrawer.onClose}>
        {profilerDrawer.audienceMode === 'creation' ? (
          <Suspense fallback={(
            <p className="drawer-lazy-status" role="status" aria-live="polite">
              Chargement du profiler…
            </p>
          )}>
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
          </Suspense>
        ) : null}
      </WorkbenchProfilerDrawer>
      <WorkbenchStatusStrip
        backend={statusStrip.backend}
        metricsStore={statusStrip.metricsStore}
        simulationQuality={statusStrip.simulationQuality}
        phase={statusStrip.phase}
        emissionEnabled={statusStrip.emissionEnabled}
        faceApertureRequested={statusStrip.faceApertureRequested}
        realism={statusStrip.realism}
        volumeQuality={statusStrip.volumeQuality}
        gpuCostControls={statusStrip.gpuCostControls}
        audienceMode={appBar.audienceMode}
      />
      {onboarding?.open && (
        <WorkbenchOnboarding
          key={appBar.isVolume ? 'volume' : viewport.planarLabMode}
          workshop={appBar.isVolume ? 'volume' : viewport.planarLabMode}
          onDismiss={onboarding.onDismiss}
        />
      )}
      {help.open && (
        <Suspense fallback={null}>
          <WorkbenchHelpDialog
            open
            workshop={appBar.isVolume ? 'volume' : viewport.planarLabMode}
            onClose={help.onClose}
            onReplayOnboarding={help.onReplayOnboarding}
            onReplayWelcome={help.onReplayWelcome}
          />
        </Suspense>
      )}
      <AppComparisonDialogs lookImageComparison={lookImageComparison} />
      {controls.volume.workspace.state.importPreview && (
        <SceneBundleImportDialog
          key={controls.volume.workspace.state.importPreview.operationId}
          preview={controls.volume.workspace.state.importPreview}
          onConfirm={(id, choice, transfer) => { void controls.volume.workspace.actions.confirmSceneImport(id, choice, transfer); }}
          onCancel={controls.volume.workspace.actions.cancelSceneImport}
        />
      )}
      <SceneImportFocusReturn
        preview={controls.volume.workspace.state.importPreview}
        busy={controls.operation.active !== null}
      />
      <CommandPalette
        open={commandPalette.open}
        commands={commandPalette.commands}
        onClose={commandPalette.onClose}
      />
    </main>
  );
}
