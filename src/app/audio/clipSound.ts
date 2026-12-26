/**
 * C232a: the sound track of a clip. It has its own clock: the studio stops its own when the sound is cut or the
 * fire paused, and a film whose track stops would lose its picture. Silence is then recorded instead.
 */
export interface ClipSound {
  readonly track: MediaStreamTrack;
  /** The studio's sound, whenever it exists; a new one replaces it. */
  readonly feed: (stream: MediaStream) => void;
  readonly close: () => void;
}

/** To be called inside a click: browsers only start a clock there. Null without sound support. */
export function openClipSound(factory: () => AudioContext = () => new AudioContext()): ClipSound | null {
  let context: AudioContext;
  try { context = factory(); } catch { return null; }
  const output = context.createMediaStreamDestination(), silence = context.createConstantSource();
  silence.offset.value = 0;
  silence.connect(output);
  silence.start();
  void context.resume().catch(() => {});
  let source: MediaStreamAudioSourceNode | null = null;
  return {
    track: output.stream.getAudioTracks()[0],
    feed: (stream) => {
      source?.disconnect();
      source = context.createMediaStreamSource(stream);
      source.connect(output);
    },
    close: () => { source?.disconnect(); void context.close().catch(() => {}); },
  };
}
