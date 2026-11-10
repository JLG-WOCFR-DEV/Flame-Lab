import { KeyboardHelp } from './KeyboardHelp.tsx';
import { createGridSpec, GRID_TIERS, type GridTier } from '../core/sim/gridSpec.ts';
import { CARRIED_TOOL, TOOLS } from '../core/tools.ts';
import { CarriedGauge } from './CarriedGauge.tsx';
import { GrimoirePanel } from './GrimoirePanel.tsx';
import { DeferredExpertDrawer } from './DeferredExpertDrawer.tsx';
import { Icon } from './Icon.tsx';
import { PresetBar } from './PresetBar.tsx';
import { ToolDock } from './ToolDock.tsx';
import { useFlameStudio } from './useFlameStudio.ts';
import { ActionBar } from './ActionBar.tsx';
import { StudioAudioControl } from './audio/StudioAudioControl.tsx';
import { PreparationPreview } from './PreparationPreview.tsx';

const tierLabels: Record<GridTier, string> = { S: 'S · Fluide', M: 'M · Équilibré', L: 'L · Détaillé', XL: 'XL · Maximum' };

export function AppShell() {
  const { grimoireOpen, grimoireAvailable, toggleGrimoire, grimoireNotice, castFromPanel, shortcutsEnabled, setShortcutsEnabled, helpOpen, setHelpOpen, toolNotice, presetId, preparationPreset, tier, tool, phase, error, notice, paused, togglePause, expertOpen, values, hud, canvasRef, coreRef, bottomRef, audio,
    snapshotDocument, resetStudio, expertTrigger, ready, preset, rebuild, selectPreset, selectTool, changeParameter, closeExpert, openExpert, retry } = useFlameStudio();
  const firstPerson = preset.firstPerson !== undefined;
  const activeTool = tool === 'porte' ? CARRIED_TOOL : TOOLS.find((entry) => entry.id === tool)!;
  const toolHelp = grimoireOpen ? 'Grimoire · maintenez pour une boule, tracez un trait, une boucle, une spirale, balayez, ou touchez deux fois'
    : tool === 'none' ? (firstPerson ? 'Pointez pour regarder · flèches ou ZQSD pour marcher' : 'Glissez pour explorer · pincez ou faites défiler pour zoomer')
    : tool === 'porte' ? 'Lance porté · maintenez pour projeter · le gaz s’allume à la veilleuse'
      : `${activeTool.label} · ${tool === 'explosion' || tool === 'etincelle' ? 'appuyez pour un tir visuel' : 'maintenez dans la scène'}`;
  const keyHelp = grimoireOpen ? 'Clavier : 1–6 lancent les sorts · flèches pour viser · G ferme le grimoire'
    : firstPerson ? 'Clavier : 1–8 · flèches ou ZQSD pour marcher · Espace pour agir · V veilleuse'
    : 'Clavier : 1–7 · G grimoire · Tab vers la scène · flèches pour viser · Espace pour agir';
  const grid = createGridSpec(tier, preset.worldHeight, preset.aspect);
  return <main className="studio" data-phase={phase}>
    <a className="skip-link" href="#flame-viewport" onClick={(event) => { event.preventDefault(); canvasRef.current?.focus(); }}>Aller à la scène</a>
    <canvas ref={canvasRef} id="flame-viewport" className={`viewport ${tool !== 'none' || grimoireOpen ? 'viewport--tool' : ''} ${firstPerson ? 'viewport--first-person' : ''}`}
      role="application" aria-roledescription="scène interactive" tabIndex={ready ? 0 : -1} aria-label={`Scène ${preset.label}. ${grimoireOpen ? 'Grimoire ouvert' : `Outil ${activeTool.label}`}.`}
      aria-describedby="viewport-help" aria-busy={!ready} />
    <span className="keyboard-aim" aria-hidden="true" />
    {/* C68: the gesture's trace, drawn in the DOM over the scene, never in the volume. */}
    <svg className="grimoire-trace" aria-hidden="true" data-state="idle"><polyline points="" /><circle r="0" /></svg>
    <PreparationPreview preset={preparationPreset} ready={ready} failed={phase === 'error'} />
    <header className="studio-header">
      <a className="wordmark" href="./" aria-label="Flame Lab, accueil du studio"><Icon name="flame" size={23} /><span>Flame<span className="wordmark-light"> lab</span></span><span className="alpha-label">Core v2</span></a>
      <div className="header-controls">
        <nav className="mode-switch surface" aria-label="Mode">
          <a href="./" aria-current="page">3D</a>
          <a href="./flamme2d.html">2D</a>
        </nav>
        <button type="button" className="help-trigger surface" aria-label="Aide clavier" aria-haspopup="dialog" aria-expanded={helpOpen} aria-controls={helpOpen ? 'keyboard-help' : undefined} aria-keyshortcuts="Shift+/" onClick={() => setHelpOpen(true)}>?</button>
        <StudioAudioControl audio={audio} />
        <label className="tier-control"><span>Qualité</span><select aria-label="Qualité de la grille" value={tier} disabled={!ready} onChange={(event) => { void rebuild(presetId, event.target.value as GridTier); }}>
          {GRID_TIERS.map((entry) => <option key={entry} value={entry}>{tierLabels[entry]}</option>)}
        </select></label>
        <button ref={expertTrigger} type="button" className="expert-trigger surface" aria-label="Expert" aria-haspopup="dialog" aria-expanded={expertOpen} aria-controls="expert-drawer"
          onClick={openExpert}><Icon name="sliders" size={18} /><span>Expert</span></button>
      </div>
    </header>
    <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{toolNotice}</p>
    <ActionBar ready={ready} canvasRef={canvasRef} coreRef={coreRef} snapshotDocument={snapshotDocument} onReset={resetStudio} notice={notice} paused={paused} onTogglePause={togglePause} />
    <div className="scene-heading"><p>Studio de feu</p><h1>{preset.label}</h1><span>Une expérience visuelle à façonner.</span></div>
    <div className="hud" aria-label="Performances" aria-live="off"><span className={`live-dot ${ready ? 'live-dot--ready' : ''}`} />
      <span>{ready && hud.fps > 0 ? `${hud.fps} fps` : '— fps'}</span><span className="hud-divider">/</span><span>{grid.dims.join(' × ')}</span>
    </div>
    <div className={`scene-status ${phase === 'error' ? 'scene-status--error' : ''}`} role={phase === 'error' ? 'alert' : 'status'} aria-live={phase === 'error' ? 'assertive' : 'polite'} aria-atomic="true">
      {phase === 'error' ? <><strong>Le studio n’a pas pu démarrer</strong><p>{error}</p><button type="button" className="surface" onClick={retry}>Réessayer</button></> : !ready ? <><span className="preparation-mark" aria-hidden="true" /><span>{phase === 'warming' ? 'Préparation de la recette…' : 'Préparation du studio…'}</span><small>Aperçu visuel · la scène arrive</small></> : <span className="sr-only">{preset.label}, scène prête.</span>}
    </div>
    {hud.suggestedTier && ready && <button type="button" className="quality-suggestion surface" onClick={() => { void rebuild(presetId, hud.suggestedTier!); }}>Passer en {hud.suggestedTier} pour plus de fluidité</button>}
    <div className="studio-bottom" ref={bottomRef}>
      {firstPerson && tool === 'porte' && <CarriedGauge coreRef={coreRef} ready={ready} />}
      {grimoireOpen && <GrimoirePanel coreRef={coreRef} ready={ready} presetId={presetId} message={grimoireNotice} onCast={castFromPanel} />}
      <p id="viewport-help" className="tool-help">{toolHelp}<span>{keyHelp}</span></p>
      <ToolDock selected={tool} disabled={!ready} onSelect={selectTool} carried={firstPerson}
        grimoire={grimoireAvailable ? { open: grimoireOpen, onToggle: toggleGrimoire } : null} />
      <PresetBar selected={presetId} tier={tier} disabled={!ready} onSelect={selectPreset} />
    </div>
    {helpOpen && <KeyboardHelp open firstPerson={firstPerson} grimoire={grimoireAvailable} shortcutsEnabled={shortcutsEnabled} onShortcutsChange={setShortcutsEnabled} onClose={() => setHelpOpen(false)} />}
    <DeferredExpertDrawer open={expertOpen} disabled={!ready} values={values} onChange={changeParameter} onClose={closeExpert} onReset={() => { void rebuild(presetId, tier, true); }} />
  </main>;
}
