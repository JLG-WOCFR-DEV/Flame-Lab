import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { WOOD_PACE } from '../core/hearthLife.ts';
import { LIGHTING } from '../core/lighting.ts';
import { DomainGrid } from './DomainGrid.tsx';
import { KeyboardHelp } from './KeyboardHelp.tsx';
import { GRID_TIERS, type GridTier } from '../core/sim/gridSpec.ts';
import { CARRIED_TOOL, HANDHELD_TOOL, TOOLS } from '../core/tools.ts';
import { CarriedGauge } from './CarriedGauge.tsx';
import { GrimoirePanel } from './GrimoirePanel.tsx';
import { DeferredExpertDrawer } from './DeferredExpertDrawer.tsx';
import { AIR_CHOICES, fuelChoices } from './fireChoices.ts';
import { GraphicsSettings, SimpleSettings, WindSettings } from './SimpleSettings.tsx';
import { Icon } from './Icon.tsx';
import { PresetBar } from './PresetBar.tsx';
import { ToolDock } from './ToolDock.tsx';
import { useFlameStudio } from './useFlameStudio.ts';
import { useHearthside } from './useHearthside.ts';
import { ActionBar } from './ActionBar.tsx';
import { StudioAudioControl } from './audio/StudioAudioControl.tsx';
import { PreparationPreview } from './PreparationPreview.tsx';
import { PaddlePanel } from './PaddlePanel.tsx';
import { WetFireNotice } from './WetFireNotice.tsx';
import { RescuePanel } from './RescuePanel.tsx';
import { FirstStepsGuide } from './FirstStepsGuide.tsx';
import { FIRST_STEPS_DELAY, firstStepsSeen, rememberFirstSteps } from './firstSteps.ts';
import { FieldLegend, FieldViews } from './FieldViews.tsx';
import { PyroPanel, useActionKey } from './PyroPanel.tsx';
import { WIDE_FLOOR_STEP, WorkshopPanel, workshopFloor } from './WorkshopPanel.tsx';
import { AmbiencePanel } from './AmbiencePanel.tsx';
import type { AmbienceId, WeatherId } from '../core/render/ambience.ts';
import type { FieldView } from '../core/engine/FlameEngine.ts';
import { LOGS_PREVIEW } from './welcomeFire.ts';
import { namesAmbience, readAmbience, urlWithAmbience } from './ambienceLink.ts';

const tierLabels: Record<GridTier, string> = { S: 'S · Fluide', M: 'M · Équilibré', L: 'L · Détaillé', XL: 'XL · Maximum' };

/** C169: how long the first-use tool hint stays visible (wall time, UI only). */
const TOOL_HINT_MS = 4000;

export function AppShell() {
  const { toggleLogs, inDecor, saveToolSettings, toolRadii, toolSelection, gust, attempt, cinema: hidden, toggleCinema, profile, selectProfile, showHud, setShowHud, grimoireOpen, grimoireAvailable, toggleGrimoire, grimoireNotice, castFromPanel, shortcutsEnabled, setShortcutsEnabled, helpOpen, openHelp, closeHelp, toolNotice, setToolNotice, presetId, preparationTarget, tier, tool, phase, error, notice, paused, togglePause, expertOpen, values, hud, canvasRef, coreRef, bottomRef, audio,
    capabilities, setExporting,
    paddleActive, paddleChange, togglePaddle, canRecoverDraft, recoverDraft, floorMode, setFloorMode, history, undo, redo,
    handTaken, spectacleAvailable, spectacleCue, toggleSpectacle, pyroVj, authoredWind,
    snapshotDocument, resetStudio, ready, preset, rebuild, selectPreset, selectTool, changeParameter, resetParameter, simplePositions,
    windOrientation, changeWind, changeFireChoice, airChoice, fuelChoice, changeSimpleControl, previewSimpleControl, cancelSimpleControl, closeExpert, openExpert, retry } = useFlameStudio();
  const [showGrid,setShowGrid] = useState(false);
  const [wire, setWire] = useState(false);
  const [wind, setWind] = useState(false);
  const [windMount, setWindMount] = useState<HTMLDivElement | null>(null);
  const [field, setField] = useState<FieldView>(0);
  const [exportMount, setExportMount] = useState<HTMLDivElement | null>(null);
  const [pyroOpen, setPyroOpen] = useState(false);
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const closeWorkshop = () => { setWorkshopOpen(false); setFloorMode(null); };
  // C201: the recipe decides (the clearing around the logs that burn out) until a décor is picked, then for every recipe.
  // C204: a shared link names the choices of the panel.
  const [linked] = useState(() => readAmbience(location.search));
  const [ambienceChoice, setAmbienceChoice] = useState<AmbienceId | null>(linked.decor);
  const [weather, setWeather] = useState<WeatherId>(linked.weather);
  // C244: the lens is on until the button takes it off.
  const [lens, setLens] = useState(linked.lens);
  // C178: the recipe decides (Fumée, Explosion) until `?fumee=` or the button does, then for every recipe.
  const [smokeChoice, setSmokeChoice] = useState(linked.smoke);
  const smokeLook = smokeChoice ?? preset.smokeLook ?? false;
  // C188: the same rule for the luminous sheets.
  const [sheetChoice, setSheetChoice] = useState(linked.sheets);
  const ambienceLink = (href: string) => urlWithAmbience(href, { decor: ambienceChoice, weather, lens, smoke: smokeChoice, sheets: sheetChoice });
  useEffect(() => {
    if (namesAmbience(location.href)) window.history.replaceState(window.history.state, '', ambienceLink(location.href));
  }, [ambienceChoice, weather, lens, smokeChoice, sheetChoice]); // eslint-disable-line react-hooks/exhaustive-deps
  const [fieldScale, setFieldScale] = useState(1);
  const firstPerson = preset.firstPerson !== undefined;
  // C251: the recipe puts a weapon in the hands; the scene keeps its orbit and its other tools.
  const armed = preset.stream !== undefined, inHand = armed && tool === 'porte';
  const detonate = () => {
    if (capabilities.pyro.state === 'unavailable') {
      if (capabilities.pyro.reason) setToolNotice(capabilities.pyro.reason);
      return;
    }
    if (ready) coreRef.current?.detonate?.();
  };
  const core = coreRef.current;
  // A rebuilt engine starts on the décor of its recipe: replay the chosen ambience and weather.
  useEffect(() => { if (ready) { core?.setAmbience?.(ambienceChoice ?? (inDecor ? 'studio' : null)); core?.setWeather?.(weather); if (core?.lensLook && core.lensLook.on !== lens) core.setLens?.(lens); core?.setSmokeLook?.(smokeChoice); core?.setFlameSheets?.(sheetChoice); } }, [core, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // C176.2: a log on the burning hearth; the core ignores it while another one is falling. On a hearth
  // too cold to light it, the same button starts the fire again.
  const canAddLog = ready && Boolean(core?.logFeed) && capabilities.buches.state === 'available';
  // C213: a hearth laid cold waits for a match; a dead one gets fresh wood, then its match.
  const lighting = core?.hearthLighting ?? null;
  const catching = lighting?.phase === 'allumette' || lighting?.phase === 'prend';
  const relight = !catching && core?.logFeed?.lit === false;
  const addLog = () => {
    const engine = coreRef.current;
    if (!canAddLog || !engine) return;
    const phase = engine.hearthLighting?.phase ?? 'feu';
    if (phase === 'froid') engine.lightHearth?.();
    else if (phase !== 'feu') return;
    else if (engine.logFeed?.lit !== false) engine.addLog?.();
    else if (engine.layHearth?.()) engine.lightHearth?.(LIGHTING.look);
    else engine.resetSimulation();
  };
  useActionKey('b', canAddLog && shortcutsEnabled, addLog);
  // C177: the fireplace to watch, and the wood that burns down in twenty seconds.
  const hearthside = useHearthside(coreRef, ready, { muted: audio.preferences.muted, toggle: audio.toggle });
  const cinema = hidden || hearthside.on;
  const fastWood = ready && (core?.woodPace ?? 1) > 1;
  const [, setPaceClicks] = useState(0);
  const toggleFastWood = () => { coreRef.current?.setWoodPace?.(fastWood ? 1 : WOOD_PACE.fast); setPaceClicks((n) => n + 1); };
  // C202: the same button blows the candle out, then lights it again.
  const candle = ready ? core?.candle : null;
  const toggleCandle = () => { const engine = coreRef.current; if (engine?.candle?.lit) engine.blowCandle?.(); else engine?.lightCandle?.(); };
  useActionKey('b', Boolean(candle) && shortcutsEnabled, toggleCandle);
  useActionKey('x', ready && shortcutsEnabled && capabilities.pyro.state !== 'unavailable' && Boolean(core?.detonate), detonate);
  useEffect(() => { if (ready) core?.setDebugField?.(field, fieldScale); }, [core, ready, field, fieldScale]);
  const effectiveWind = core?.effectiveWind ?? core?.flow.wind;
  // Nothing is available while a scene is prepared, except to give up the paddle being added or put away.
  const paddleAvailable = (paddleChange !== null || capabilities.palette.state !== 'unavailable') && Boolean(core?.configurePaddle);
  const activeTool = tool === 'porte' ? (firstPerson ? CARRIED_TOOL : HANDHELD_TOOL) : TOOLS.find((entry) => entry.id === tool)!;
  const movingPaddle = paddleActive && tool === 'none';
  const toolHelp = floorMode === 'pour' ? 'Essence · glissez au sol pour verser une traînée jusqu’au feu' : floorMode === 'bidon' ? 'Bidons · cliquez au sol pour en poser (trois au plus), près du feu ou au bout d’une traînée' : tool === 'eau' ? 'Maintenez pour arroser le foyer ou le métal chaud · relâchez pour remplir l’arrosoir'
    : tool === 'souffle' && preset.id === 'brasier' ? 'Maintenez le souffle sur les braises encore rouges pour raviver le foyer'
    : tool === 'souffle' && core?.foyerMode ? 'Maintenez le souffle sur les braises encore chaudes des bûches pour les raviver'
    : movingPaddle ? 'Saisissez la palette et glissez-la dans le feu'
    : grimoireOpen ? 'Choisissez un sort · cliquez dans la scène pour déplacer la cible'
    : tool === 'none' ? (firstPerson ? 'Pointez pour regarder · flèches ou ZQSD pour marcher' : 'Sans outil · au toucher, glissez pour tourner ou pincez pour zoomer')
    : inHand ? 'Maintenez pour tirer · bougez pour balayer'
    : tool === 'porte' ? 'Lance porté · maintenez pour projeter · le gaz s’allume à la veilleuse'
      : `${activeTool.label} · ${tool === 'explosion' || tool === 'etincelle' ? 'appuyez pour un tir visuel' : 'maintenez dans la scène'}`;
  const keyHelp = movingPaddle ? 'Clavier · flèches pour déplacer · Page haut/bas pour la profondeur · Q/E pour incliner · Échap pour lâcher'
    : grimoireOpen ? 'Clavier : 1–6 lancent les sorts · flèches pour la cible · G ferme les sorts'
    : firstPerson ? 'Clavier : 1–8 · flèches ou ZQSD pour marcher · Espace pour agir · V veilleuse'
    : inHand ? 'Clavier : flèches pour viser · Espace pour tirer · P fige l’image, on tourne alors autour'
    : 'Clavier : 1–7 · G sorts · Tab vers la scène · flèches pour viser · Espace pour agir';
  const resetRecipe = () => { void rebuild(presetId, tier, true); };
  // C169: the tool help is no longer permanent text. It shows briefly the first time each tool is
  // chosen in the session and otherwise stays for screen readers only (#viewport-help).
  const [toolHint, setToolHint] = useState(false);
  const hintedTools = useRef(new Set<string>());
  useEffect(() => {
    if (toolSelection === 0 || tool === 'none' || hintedTools.current.has(tool)) return;
    hintedTools.current.add(tool);
    setToolHint(true);
    const timer = setTimeout(() => setToolHint(false), TOOL_HINT_MS);
    return () => clearTimeout(timer);
    // Keyed on the selection counter: a tool restored from a document shows no hint.
  }, [toolSelection]);
  // C206: the first steps, once, over the welcome fire; the help opens them again.
  const [steps, setSteps] = useState<'attente' | 'ouvert' | 'ferme'>(() => (firstStepsSeen() ? 'ferme' : 'attente'));
  const [step, setStep] = useState<string | null>(null);
  const hearth = ready && Boolean(core?.logFeed) && core?.toolInUse !== undefined;
  const guided = hearth && steps === 'ouvert' && (lighting?.phase ?? 'feu') === 'feu' && !cinema && !spectacleCue && !grimoireOpen;
  useEffect(() => {
    if (!hearth || steps !== 'attente') return;
    const timer = setTimeout(() => setSteps('ouvert'), FIRST_STEPS_DELAY * 1000);
    return () => clearTimeout(timer);
  }, [hearth, steps]);
  const closeSteps = () => { rememberFirstSteps(); setSteps('ferme'); };
  const spectacle = spectacleAvailable ? { active: Boolean(spectacleCue), toggle: toggleSpectacle } : undefined;
  return <main className="studio" data-phase={phase} data-cinema={cinema || undefined} data-hearthside={hearthside.on || undefined}>
    <a className="skip-link" href="#flame-viewport" onClick={(event) => { event.preventDefault(); canvasRef.current?.focus(); }}>Aller à la scène</a>
    <div className="stage">
    <canvas key={attempt} ref={canvasRef} id="flame-viewport" className={`viewport ${tool !== 'none' ? 'viewport--tool' : ''} ${firstPerson ? 'viewport--first-person' : ''}`}
      role="application" aria-roledescription="scène interactive" tabIndex={ready ? 0 : -1} aria-label={`Scène ${preset.label}. ${movingPaddle ? 'Outil Palette' : grimoireOpen ? 'Sorts ouverts' : tool === 'none' ? 'Sans outil' : `Outil ${activeTool.label}`}.`}
      aria-describedby="viewport-help" aria-busy={!ready} />
    {(showGrid || wire) && ready && core && !cinema && <DomainGrid core={core} wire={wire} />}
    <span className="keyboard-aim" aria-hidden="true" />
    {/* C73: the spells' target, a DOM mark over the scene, never in the volume. */}
    <span className="spell-target" aria-hidden="true" />
    </div>
    {hearthside.on && <p className="hearthside-hint" role="status" data-shown={hearthside.hint || undefined}>Touchez l’écran ou une touche pour reprendre la main</p>}
    <PreparationPreview {...preparationTarget} ready={ready} failed={phase === 'error'} />
    <div className="scene-heading">
      <h1 className="sr-only">{preset.label}</h1>
      <div className="recipes-corner" hidden={cinema}><PresetBar selected={presetId} logs={ready ? Boolean(core?.logFeed) : preparationTarget.sceneId === LOGS_PREVIEW} tier={tier} disabled={!ready} onSelect={selectPreset} /></div>
      {ready && !hearthside.on && <button type="button" className="cinema-toggle" aria-pressed={cinema} aria-keyshortcuts="H"
        aria-label={cinema ? 'Afficher l’interface' : 'Masquer l’interface'}
        title={cinema ? 'Afficher l’interface (H)' : 'Masquer l’interface (H)'} onClick={toggleCinema}>
        <Icon name={cinema ? 'eye' : 'cinema'} size={18} />
      </button>}
      {wind && ready && !cinema && <div className="wind-mount" ref={setWindMount} />}
      {wind && ready && effectiveWind && !cinema && <output className="wind-indicator"> Vent · {Math.hypot(...effectiveWind).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m/s² · XYZ ({effectiveWind.map(n => n.toFixed(2)).join(' / ')})</output>}
      {ready && core?.setDebugField && !cinema && <FieldLegend field={field} onClose={() => setField(0)} />}
    </div>
    <div hidden={cinema}>
    <header className="studio-header">
      <div className="header-start">
        <a className="wordmark" href="./" aria-label="Flame Lab, accueil du studio"><Icon name="flame" size={23} /><span>Flame<span className="wordmark-light"> lab</span></span><span className="alpha-label">Core v2</span></a>
        <GraphicsSettings fps={ready ? hud.fps : 0} showHud={showHud} onShowHud={setShowHud} profile={profile} onProfile={selectProfile} disabled={!ready}
          qualityControl={<label className="profile-setting"><span>Qualité</span><select aria-label="Qualité de la grille" value={tier} disabled={!ready} onChange={(event) => { void rebuild(presetId, event.target.value as GridTier); }}>
            {GRID_TIERS.map((entry) => <option key={entry} value={entry}>{tierLabels[entry]}</option>)}
          </select></label>}
          debugField={null}
        />
        {core?.setDebugField && <FieldViews field={field} scale={fieldScale} onField={setField} onScale={setFieldScale} disabled={!ready} />}
        {core?.setAmbience && <AmbiencePanel ambience={ambienceChoice ?? core.ambienceId ?? 'studio'} weather={weather} disabled={!ready}
          onAmbience={id => { setAmbienceChoice(id); core.setAmbience?.(id); }} onWeather={id => { setWeather(id); core.setWeather?.(id); }}
          lens={core.setLens ? { on: lens, spared: core.lensLook?.spared ?? false, onToggle: () => { const next = !lens; setLens(next); core.setLens?.(next); } } : null}
          smoke={core.setSmokeLook ? { on: smokeLook, onToggle: () => { const next = !smokeLook; setSmokeChoice(next); core.setSmokeLook?.(next); } } : null}
          sheets={core.setFlameSheets && typeof core.flameSheets === 'boolean' ? { on: core.flameSheets, onToggle: () => { const next = !core.flameSheets; setSheetChoice(next); core.setFlameSheets?.(next); } } : null}
          logs={core.setFoyer && preset.id === 'bois' && !core.paddle ? { on: Boolean(core.foyerMode), disabled: capabilities.buches.state === 'unavailable', reason: capabilities.buches.reason, onToggle: () => { if (capabilities.buches.state === 'unavailable') { if (capabilities.buches.reason) setToolNotice(capabilities.buches.reason); return; } void toggleLogs(); } } : null} />}
      </div>
      <div className="header-controls">
        <nav className="mode-switch surface" aria-label="Mode">
          <a href="./" aria-current="page">3D</a>
          <a href="./flamme2d.html">2D</a>
        </nav>
        <button type="button" className="help-trigger surface" aria-label="Aide clavier" aria-haspopup="dialog" aria-expanded={helpOpen} aria-controls={helpOpen ? 'keyboard-help' : undefined} aria-keyshortcuts="Shift+/" onClick={openHelp}>?</button>
        <div className="export-slot" ref={setExportMount} />
        <StudioAudioControl audio={audio} pyroVj={core?.setSimulationPlayback ? pyroVj : undefined} shortcutsEnabled={shortcutsEnabled} />
        <SimpleSettings toolSelection={toolSelection} toolPanel={<>
          <strong>{grimoireOpen ? 'Sorts' : movingPaddle ? 'Palette' : tool === 'none' ? (firstPerson ? 'Regard' : 'Sans outil') : activeTool.label}</strong>
          <p className="tool-inspector-hint">{toolHelp}</p>
          {!grimoireOpen && tool !== 'none' && tool !== 'porte' && core?.toolRadiusScales && <label className="profile-setting">Rayon d’action
            <select value={toolRadii?.[tool] ?? 1} disabled={!ready} onChange={event => {
              const radius = Number(event.target.value);
              saveToolSettings({ toolRadii: { ...toolRadii, [tool]: radius } });
            }}>
              {[0.5, 0.75, 1, 1.5, 2].map(radius => <option key={radius} value={radius}>{radius * 100} %</option>)}
            </select>
          </label>}
          {tool === 'none' && !movingPaddle && !grimoireOpen && <label className="hud-setting"><input type="checkbox" checked={shortcutsEnabled} onChange={e => setShortcutsEnabled(e.target.checked)} />Raccourcis clavier du studio</label>}
          {firstPerson && tool === 'porte' && <CarriedGauge onEdit={lit => saveToolSettings({ carriedPilot: lit })} coreRef={coreRef} ready={ready} />}
          {ready && movingPaddle && core?.paddle && <PaddlePanel onEdit={() => {
            const paddle = core.paddle;
            if (paddle) saveToolSettings({ paddleSettings: { shape: paddle.pose.shape ?? 'palette', angle: paddle.targetAngle, target: [...paddle.target] } });
          }} canvasRef={canvasRef} core={core} paddle={core.paddle}
            paused={paused} allowDrag={movingPaddle} shortcutsEnabled={shortcutsEnabled} />}
        </>} allowShrink={!preset.show} domainSteps={core?.domainSteps} cellSize={core?.solverForTools.grid.cellSize}
          onDomainAxis={(axis, step) => { void rebuild(presetId, tier, false, undefined, { axis, step }); }} domainScale={core?.domainScale} domainSize={core?.solverForTools.grid.worldSize}
          onDomainScale={scale => { void rebuild(presetId, tier, false, scale); }} showGrid={showGrid} onShowGrid={setShowGrid} disabled={!ready} positions={simplePositions} expertOpen={expertOpen}
          onPreview={previewSimpleControl} onChange={changeSimpleControl} onCancel={cancelSimpleControl}
          onReset={resetRecipe} onOpenExpert={openExpert}
          fireChoices={profile !== 'approx' && [['Air', AIR_CHOICES, airChoice] as const, ['Combustible', fuelChoices(presetId), fuelChoice] as const]
            .map(([label, choices, current]) => choices.length > 0 && <label key={label} className="profile-setting">{label}
              <select aria-label={label} value={current ?? ''} disabled={!ready} onChange={event => { const next = choices.find(choice => choice.id === event.target.value); if (next) changeFireChoice(label, next.patch); }}>
                {current === null && <option value="">Personnalisé</option>}
                {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
              </select></label>)}
          windPanel={core && <WindSettings mount={windMount} key={presetId} core={core} wind={authoredWind} gust={gust} orientation={windOrientation} supportsGust={Boolean(core.setGust)} disabled={!ready} onApply={changeWind} show={wind} onShow={setWind} />}
          wireControl={<label className="hud-setting"><input type="checkbox" checked={wire} onChange={e => setWire(e.target.checked)} />Domaine en fil de fer</label>}
        />
      </div>
    </header>
    <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{toolNotice}</p>

    <div className={`scene-status ${phase === 'error' ? 'scene-status--error' : ''}`} role={phase === 'error' ? 'alert' : 'status'} aria-live={phase === 'error' ? 'assertive' : 'polite'} aria-atomic="true">
      {phase === 'error' ? <><strong>Le studio n’a pas pu démarrer</strong><p>{error}</p><button type="button" className="surface" onClick={retry}>Réessayer</button>
        {profile !== 'approx' && <button type="button" className="surface" onClick={() => selectProfile('approx')}>Lancer en mode Basique (approximé)</button>}</> : !ready ? <><span className="preparation-mark" aria-hidden="true" /><span>{phase === 'warming' ? 'Préparation de la recette…' : 'Préparation du studio…'}</span><small>Aperçu visuel · la scène arrive</small></> : <span className="sr-only">{preset.label}, scène prête.</span>}
    </div>
    {hud.suggestedTier && ready && core?.rescue?.phase !== 'running' && <button type="button" className="quality-suggestion surface" onClick={() => { void rebuild(presetId, hud.suggestedTier!); }}>Passer en {hud.suggestedTier} pour plus de fluidité</button>}
    <div className="studio-bottom" ref={bottomRef} data-spectacle={Boolean(spectacleCue) || undefined}>
      <p id="viewport-help" className={`tool-help${(inHand ? ready && !handTaken && !cinema : toolHint && tool !== 'none') && !guided && !grimoireOpen && !movingPaddle ? ' tool-help--hint' : ''}`}>{toolHelp}{!firstPerson && !inHand && <span>Clic gauche : action · glisser droit : rotation · glisser molette : déplacer · rouler : zoomer</span>}<span>{keyHelp}</span></p>
      <p className="spectacle-status" role="status" aria-atomic="true">{spectacleCue ? `${paused ? 'En pause · ' : ''}${spectacleCue}` : ''}</p>
      {guided && <FirstStepsGuide coreRef={coreRef} tool={tool} onTool={(next) => { void selectTool(next); }} onStep={setStep} onClose={closeSteps}
        onCabin={() => { closeSteps(); void selectPreset('cabane'); }} />}
      {!guided && !preset.show && candle?.lit !== false && <WetFireNotice soaked={hud.soaked} preset={presetId} tool={tool} disabled={!ready} onDry={() => coreRef.current?.resetSimulation()} />}
      {/* C214: the six spells stand by the scene, not in the closed inspector. */}
      {grimoireOpen && <GrimoirePanel coreRef={coreRef} ready={ready} message={grimoireNotice} onCast={castFromPanel} />}
      {/* C214: the playback keys and the main action of the scene share one line on wide screens. */}
      <div className="main-line">
      <ActionBar ready={ready} canvasRef={canvasRef} coreRef={coreRef} snapshotDocument={snapshotDocument} onReset={resetStudio} notice={notice} canRecoverDraft={canRecoverDraft} onRecoverDraft={recoverDraft} paused={paused} onTogglePause={togglePause} exportMount={exportMount}
        history={history} onUndo={undo} onRedo={redo} spectacle={spectacle} capabilities={capabilities} onExportingChange={setExporting} ambienceLink={ambienceLink}
        audio={{ muted: audio.preferences.muted || audio.preferences.volume === 0, record: audio.record }} />
      {presetId === 'explosion' && ready && <button type="button" className="detonate-cta" aria-keyshortcuts="X" disabled={capabilities.pyro.state === 'unavailable'} title={capabilities.pyro.reason} onClick={detonate}>Détoner <kbd>X</kbd></button>}
      {ready && core?.logFeed && <div className="hearth-actions"><button type="button" className="detonate-cta" data-guided={(guided && step === 'buche') || undefined} aria-keyshortcuts="B" disabled={!canAddLog} aria-disabled={catching || undefined} data-catching={catching || undefined} style={catching ? { '--caught': `${Math.round(100 * lighting!.growth)}%` } as CSSProperties : undefined} title={capabilities.buches.reason} onClick={addLog}>{catching ? 'Le feu prend…' : lighting?.phase === 'froid' ? (lighting.damp ? 'Bois mouillé, essayer' : 'Allumer le feu') : relight ? 'Rallumer le feu' : 'Ajouter une bûche'} {!catching && <kbd>B</kbd>}</button>
        {lighting?.phase === 'feu' && !relight && <button type="button" className="lay-hearth surface" disabled={!canAddLog} aria-label="Préparer un feu à allumer" title="Préparer un feu à allumer" onClick={() => { coreRef.current?.layHearth?.(); }}><Icon name="match" size={22} /></button>}
        {lighting?.phase === 'feu' && !relight && core?.setWoodPace && <button type="button" className="lay-hearth surface" aria-pressed={fastWood} aria-label="Accélérer le bois jusqu’aux braises" title="Accélérer le bois jusqu’aux braises" onClick={toggleFastWood}><Icon name="forward" size={22} /></button>}
        {core?.setHearthside && !catching && <button type="button" className="lay-hearth surface" aria-label="Mode cheminée" title="Mode cheminée : plein écran, avec le son" onClick={hearthside.enter}><Icon name="hearthside" size={22} /></button>}
      </div>}
      {candle && <button type="button" className="detonate-cta" aria-keyshortcuts="B" onClick={toggleCandle}>{candle.lit ? 'Souffler la bougie' : candle.spent ? 'Nouvelle bougie' : 'Rallumer la bougie'} <kbd>B</kbd></button>}
      {ready && core?.canRescue && <RescuePanel key={`${presetId}-${tier}`} coreRef={coreRef} shortcutsEnabled={shortcutsEnabled} onStart={() => { selectTool('eau'); }} />}
      {ready && typeof core?.paperSheets === 'number' && <button type="button" className="detonate-cta" disabled={capabilities.papier.state === 'unavailable'} title={capabilities.papier.reason} onClick={() => { if (capabilities.papier.state === 'unavailable') { if (capabilities.papier.reason) setToolNotice(capabilities.papier.reason); return; } coreRef.current?.throwPaper?.(); }}>Jeter une feuille</button>}
      </div>
      <div className="bottom-row" data-framing-anchor>
        <ToolDock selected={tool} disabled={!ready} onSelect={selectTool} carried={firstPerson} armed={armed}
          pyro={core?.detonate && capabilities.pyro.state !== 'unavailable' ? { open: pyroOpen, onToggle: () => { setPyroOpen(!pyroOpen); if (!pyroOpen) closeWorkshop(); } } : null}
          workshop={core?.pourFuel && capabilities.workshop.state !== 'unavailable' ? { open: workshopOpen, onToggle: () => { if (workshopOpen) closeWorkshop(); else { setWorkshopOpen(true); setPyroOpen(false); } } } : null}
          grimoire={grimoireAvailable ? { open: grimoireOpen, onToggle: toggleGrimoire } : null}
          paddle={paddleAvailable
            ? { active: paddleActive, panelOpen: paddleActive, change: paddleChange, onToggle: togglePaddle } : null} />
      </div>
    </div>
    {!cinema && <WorkshopPanel open={workshopOpen && Boolean(core?.pourFuel) && !firstPerson} onClose={closeWorkshop} coreRef={coreRef} ready={ready} mode={floorMode} onMode={setFloorMode}
      floor={workshopFloor(core)} onWiden={wide => { void rebuild(presetId, tier, false, undefined, [0, 2].map(axis => ({ axis, step: wide ? Math.max(WIDE_FLOOR_STEP, core?.domainSteps?.[axis] ?? 0) : 0 }))); }} />}
    {!cinema && <PyroPanel open={pyroOpen && Boolean(core?.detonate)} onClose={() => setPyroOpen(false)} onDetonate={detonate} onPowder={id => coreRef.current?.throwPowder?.(id)} disabled={!ready} />}
    {helpOpen && <KeyboardHelp open onFirstSteps={hearth ? () => { closeHelp(); setSteps('ouvert'); } : undefined} firstPerson={firstPerson} armed={armed} grimoire={grimoireAvailable} paddleAvailable={paddleAvailable} shortcutsEnabled={shortcutsEnabled} onShortcutsChange={setShortcutsEnabled} onClose={closeHelp} />}
    <DeferredExpertDrawer preset={preset} onResetParameter={resetParameter} open={expertOpen} disabled={!ready} values={values} fps={hud.fps} dims={hud.dims}
      onChange={changeParameter} onClose={closeExpert} onReset={resetRecipe} />
    </div>
  </main>;
}
