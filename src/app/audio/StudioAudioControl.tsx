import type { useStudioAudio } from './useStudioAudio.ts';

export function StudioAudioControl({ audio }: { audio: ReturnType<typeof useStudioAudio> }) {
  const { preferences, status, toggle, setVolume } = audio;
  const label = preferences.muted ? 'Son coupé' : 'Son activé';
  return <div className="studio-audio">
    <button type="button" className="sound-toggle surface" aria-label={label} aria-pressed={!preferences.muted}
      title={status === 'unavailable' ? 'Audio indisponible dans ce navigateur' : label} onClick={toggle}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 4 6 8H3v8h3l5 4Z" />
        <path d={preferences.muted ? 'm16 9 6 6m0-6-6 6' : 'M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14'} />
      </svg><span>{label}</span>
    </button>
    <input className="sound-volume" type="range" aria-label="Volume du feu" aria-valuetext={`${Math.round(preferences.volume * 100)} %`}
      min="0" max="1" step="0.05" value={preferences.volume} onChange={(event) => setVolume(Number(event.target.value))} />
  </div>;
}
