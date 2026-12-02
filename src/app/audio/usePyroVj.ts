import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { SimulationPlayback } from '../../core/engine/FlameEngine.ts';
import type { PyroVjFrame } from './pyroVj.ts';

type View = { phase: 'idle' | 'choose' | 'starting' | 'active'; message?: string };
type Session = {
  context: AudioContext;
  stream?: MediaStream;
  track?: HTMLAudioElement;
  url?: string;
  read?: () => PyroVjFrame | null;
  playback?: SimulationPlayback;
};

function analyserReader(context: AudioContext, analyser: AnalyserNode) {
  const spectrum = new Float32Array(analyser.frequencyBinCount);
  const bin = (hz: number) => Math.min(spectrum.length, Math.ceil(hz * analyser.fftSize / context.sampleRate));
  const edges = [bin(35), bin(180), bin(1800), bin(8000)];
  const band = (start: number, end: number) => {
    let power = 0;
    for (let i = start; i < end; i++) power += 10 ** (spectrum[i] / 10);
    return Math.max(0, Math.min(1, (10 * Math.log10(power) + 52) / 42));
  };
  let lastTime = -1;
  return (): PyroVjFrame | null => {
    const at = context.currentTime;
    if (context.state !== 'running' || at === lastTime) return null;
    lastTime = at;
    analyser.getFloatFrequencyData(spectrum);
    return { at, bass: band(edges[0], edges[1]), mid: band(edges[1], edges[2]), treble: band(edges[2], edges[3]) };
  };
}

function micError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'Accès au micro refusé. Autorisez-le dans le navigateur ou choisissez une piste locale.';
    if (error.name === 'NotFoundError') return 'Aucun micro détecté. Branchez un micro ou choisissez une piste locale.';
  }
  return 'Impossible d’ouvrir le micro. Vous pouvez choisir une piste locale.';
}

const fileError = 'Impossible de lire cette piste. Choisissez un autre fichier audio.';
const unavailable = 'L’analyse audio est indisponible sur cet appareil.';
function stopTracks(stream?: MediaStream) {
  for (const track of stream?.getTracks() ?? []) {
    track.onended = null;
    track.stop();
  }
}

export function usePyroVj({
  ready, paused, recipe, begin, attach,
}: {
  ready: boolean;
  paused: boolean;
  recipe: string;
  begin: () => boolean;
  attach: (read: () => PyroVjFrame | null) => SimulationPlayback | undefined;
}) {
  const [view, setView] = useState<View>({ phase: 'idle' });
  const session = useRef<Session | null>(null);
  const suspend = useCallback(() => {
    const current = session.current;
    if (!current) return;
    current.playback?.stop();
    current.playback = undefined;
    current.track?.pause();
  }, []);
  const stop = useCallback((message?: string) => {
    suspend();
    const current = session.current;
    session.current = null;
    if (current) {
      stopTracks(current.stream);
      if (current.track) {
        current.track.onended = null;
        current.track.onerror = null;
        current.track.removeAttribute('src');
        current.track.load();
      }
      if (current.url) URL.revokeObjectURL(current.url);
      void current.context.close().catch(() => {});
    }
    setView((previous) => previous.phase === 'idle' && previous.message === message ? previous : { phase: 'idle', message });
  }, [suspend]);
  const startPlayback = useEffectEvent(attach);
  const playTrack = useCallback((current: Session) => {
    if (current.track?.paused) {
      void current.track.play().catch((error: unknown) => {
        if (session.current === current && !(error instanceof DOMException && error.name === 'AbortError')) stop(fileError);
      });
    }
  }, [stop]);

  useEffect(() => {
    return () => stop();
  }, [stop]);

  useEffect(() => {
    const current = session.current;
    if (!ready || paused || view.phase !== 'active' || !current?.read) return;
    const playback = startPlayback(current.read);
    if (!playback) return;
    current.playback = playback;
    playTrack(current);
    return () => { if (session.current === current) suspend(); };
  }, [ready, paused, recipe, view.phase, playTrack, suspend]);

  const start = async (file?: File) => {
    if (!ready || session.current || !begin()) return;
    if (!file && !navigator.mediaDevices?.getUserMedia) {
      stop('Micro indisponible sur cette page. Choisissez une piste locale.');
      return;
    }
    if (typeof AudioContext !== 'function') { stop(unavailable); return; }
    let current: Session | undefined;
    try {
      current = { context: new AudioContext({ latencyHint: 'interactive' }) };
      session.current = current;
      const { context } = current;
      setView({ phase: 'starting', message: file ? 'Ouverture de la piste…' : 'Connexion au micro…' });
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      // Resume during the source selection gesture, before permission or decoding.
      const resuming = context.resume();
      void resuming.catch(() => { if (session.current === current) stop(unavailable); });

      if (file) {
        const track = new Audio();
        current.track = track;
        current.url = URL.createObjectURL(file);
        track.preload = 'auto';
        track.onended = () => { if (session.current === current) stop('Piste terminée.'); };
        track.onerror = () => { if (session.current === current) stop(fileError); };
        context.createMediaElementSource(track).connect(analyser).connect(context.destination);
        track.src = current.url;
        if (!paused) playTrack(current);
      } else {
        // Preserve the bass and attacks before mapping them to the show.
        const stream = await navigator.mediaDevices.getUserMedia({ audio: {
          echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        } });
        if (session.current !== current) { stopTracks(stream); return; }
        current.stream = stream;
        for (const track of stream.getAudioTracks()) {
          track.onended = () => { if (session.current === current) stop('Le micro a été déconnecté.'); };
        }
        // The microphone feeds the analyser only, so it cannot feed back through the speakers.
        context.createMediaStreamSource(stream).connect(analyser);
      }
      await resuming;
      if (session.current !== current) return;
      current.read = analyserReader(context, analyser);
      setView({ phase: 'active', message: file ? file.name : 'Micro actif' });
    } catch (error) {
      if (!current || session.current === current) stop(file ? fileError : micError(error));
    }
  };
  const toggle = () => {
    if (session.current) stop();
    else if (ready) setView({ phase: view.phase === 'choose' ? 'idle' : 'choose' });
  };
  return { view, paused: paused || !ready, ready, toggle, start, stop, suspend };
}
