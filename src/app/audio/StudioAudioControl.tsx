import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { useStudioAudio } from './useStudioAudio.ts';
import type { usePyroVj } from './usePyroVj.ts';

export function StudioAudioControl({ audio, pyroVj, shortcutsEnabled }: {
  audio: ReturnType<typeof useStudioAudio>;
  pyroVj?: ReturnType<typeof usePyroVj>;
  shortcutsEnabled: boolean;
}) {
  const { preferences, status, toggle, setVolume } = audio;
  const label = preferences.muted ? 'Son coupé' : 'Son activé';
  const percent = Math.round(preferences.volume * 100);
  // Volume and Pyro-VJ live in a small drop-down; the speaker keeps one-click mute (it unlocks audio in the gesture).
  const [volumeOpen, setVolumeOpen] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const choosing = pyroVj?.view.phase === 'choose';
  const vjActive = pyroVj?.view.phase === 'active' || pyroVj?.view.phase === 'starting';
  // Choosing a source (button or J) opens the menu: the sources are in it.
  const open = volumeOpen || choosing;
  const message = !pyroVj ? '' : pyroVj.view.phase === 'active' && pyroVj.paused ? `En pause · ${pyroVj.view.message}` : pyroVj.view.message ?? '';
  useEffect(() => {
    if (!volumeOpen) return;
    const away = (event: PointerEvent) => { if (!group.current?.contains(event.target as Node)) setVolumeOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [volumeOpen]);
  // A source choice opened by J closes with the menu: focus goes back to the arrow, not to a hidden button.
  const wasChoosing = useRef(false);
  useEffect(() => {
    const panel = group.current?.querySelector('#sound-volume-panel');
    if (wasChoosing.current && !choosing && !volumeOpen
      && (document.activeElement === document.body || panel?.contains(document.activeElement))) more.current?.focus({ preventScroll: true });
    wasChoosing.current = choosing;
  }, [choosing, volumeOpen]);
  const vjStatus = <div role="status" className={open ? 'sound-vj-status' : message ? 'sound-vj-status sound-vj-status--floating surface' : 'sr-only'}>{message}</div>;
  return <div className="studio-audio">
    <div className="sound-group" ref={group} onKeyDown={(event) => {
      if (event.key === 'Escape' && volumeOpen && !choosing) { event.stopPropagation(); setVolumeOpen(false); more.current?.focus(); }
    }}>
      <button type="button" className="sound-toggle surface" aria-label={label} aria-pressed={!preferences.muted}
        title={status === 'unavailable' ? 'Audio indisponible dans ce navigateur' : label} onClick={toggle}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M11 4 6 8H3v8h3l5 4Z" />
          <path d={preferences.muted ? 'm16 9 6 6m0-6-6 6' : 'M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14'} />
        </svg>
      </button>
      <button ref={more} type="button" className="sound-more surface" aria-label="Réglages du son"
        title={`Volume du feu · ${percent} %${pyroVj ? (vjActive ? ' · Pyro-VJ actif' : ' · Pyro-VJ') : ''}`}
        aria-expanded={open} aria-controls="sound-volume-panel" onClick={() => {
          if (choosing) { pyroVj?.toggle(); setVolumeOpen(false); } else setVolumeOpen(!volumeOpen);
        }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        {vjActive && <i className="sound-vj-dot" aria-hidden="true" />}
      </button>
      <div id="sound-volume-panel" className="sound-volume-panel surface" hidden={!open}>
        <div className="sound-volume-row">
          <input className="sound-volume" type="range" aria-label="Volume du feu" aria-valuetext={`${percent} %`}
            min="0" max="1" step="0.05" value={preferences.volume} onChange={(event) => setVolume(Number(event.target.value))} />
          <output aria-hidden="true">{percent} %</output>
        </div>
        {pyroVj && <PyroVjControl vj={pyroVj} shortcutsEnabled={shortcutsEnabled} status={open ? vjStatus : null} />}
      </div>
      {!open && pyroVj && vjStatus}
    </div>
  </div>;
}

function PyroVjControl({ vj, shortcutsEnabled, status }: { vj: ReturnType<typeof usePyroVj>; shortcutsEnabled: boolean; status: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const mic = useRef<HTMLButtonElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const sources = useRef<HTMLDivElement>(null);
  const wasChoosing = useRef(false);
  const choosing = vj.view.phase === 'choose';
  const active = vj.view.phase === 'active' || vj.view.phase === 'starting';
  useEffect(() => {
    if (choosing) mic.current?.focus({ preventScroll: true });
    else if (wasChoosing.current && (document.activeElement === document.body || sources.current?.contains(document.activeElement))) {
      trigger.current?.focus({ preventScroll: true });
    }
    wasChoosing.current = choosing;
  }, [choosing]);

  return <div className="sound-vj" onKeyDown={(event) => {
    if (event.key === 'Escape' && choosing) {
      event.stopPropagation();
      vj.toggle();
      trigger.current?.focus();
    }
  }}>
    <div className="sound-vj-row">
      <button ref={trigger} type="button" className="surface" aria-pressed={active} aria-expanded={choosing}
        aria-controls="pyro-vj-sources" aria-keyshortcuts={shortcutsEnabled ? 'J' : undefined}
        title={`Pyro-VJ · ${active ? 'Arrêter' : 'Choisir la source'}${shortcutsEnabled ? ' (J)' : ''}`}
        disabled={!vj.ready && !active} onClick={vj.toggle}>
        Pyro-VJ{active && <span aria-hidden="true"> · ■</span>}
      </button>
      <small>Le feu suit la musique : micro ou piste{shortcutsEnabled ? ' (J)' : ''}</small>
    </div>
    <div id="pyro-vj-sources" ref={sources} hidden={!choosing} role="group" aria-label="Source audio de Pyro-VJ">
      <button ref={mic} type="button" className="surface" disabled={!vj.ready} onClick={() => {
        trigger.current?.focus();
        void vj.start();
      }}>Micro</button>
      <button type="button" className="surface" disabled={!vj.ready} onClick={() => file.current?.click()}>Piste locale…</button>
      <input ref={file} type="file" accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac,.aac" hidden onChange={(event) => {
        const selection = event.target.files?.[0];
        event.target.value = '';
        if (selection) {
          trigger.current?.focus();
          void vj.start(selection);
        }
      }} />
    </div>
    {status}
  </div>;
}
