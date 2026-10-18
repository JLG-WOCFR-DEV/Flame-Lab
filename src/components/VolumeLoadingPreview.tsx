/** Existing static artwork: no canvas capture or GPU readback during rebuild. */
export function VolumeLoadingPreview({ message = 'Préparation du volume…' }: { message?: string }) {
  return (
    <div className="volume-loading-preview" aria-busy="true">
      <img src={`${import.meta.env.BASE_URL}effect-library/foyer.webp`} alt="" loading="eager" />
      <p role="status">{message}</p>
    </div>
  );
}
