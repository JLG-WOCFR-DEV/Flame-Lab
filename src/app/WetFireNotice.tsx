import type { PresetId } from '../core/presets.ts';
import type { ToolId } from '../core/tools.ts';

/** Why water stops a relight, from the CPU `soaked` estimate (no readback). */
export function wetFireMessage(soaked: number, preset: PresetId, tool: ToolId): { title: string; body: string } | null {
  if (soaked < 0.25) return null;
  const gas = tool === 'gaz' ? ' Le gaz ne s’allume jamais seul : il faut une flamme ou une étincelle.' : '';
  if (preset === 'brasier') return soaked >= 0.95
    ? { title: 'Braises noyées', body: `L’eau a refroidi la nappe. Soufflez dessus (outil Souffle) tant qu’elles rougeoient encore, environ 15 s ; une fois froides, elles ne repartent plus.${gas}` }
    : { title: 'Nappe en partie noyée', body: `La partie mouillée ne brûle plus. Soufflez sur les braises encore chaudes pour la relancer.${gas}` };
  return soaked >= 0.95
    ? { title: 'Foyer noyé', body: `L’eau a retiré au foyer son combustible et sa chaleur. La Lance et l’Étincelle ne brûlent que ce qu’elles apportent : elles ne rallument pas un bois mouillé.${gas}` }
    : { title: 'Foyer en partie mouillé', body: `Il brûle moins fort, et la part noyée ne repart pas d’elle-même.${gas}` };
}

export function WetFireNotice({ soaked, preset, tool, disabled, onDry }: {
  soaked: number; preset: PresetId; tool: ToolId; disabled: boolean; onDry: () => void;
}) {
  const message = wetFireMessage(soaked, preset, tool);
  return <div className="wet-fire-notice" role="status" aria-live="polite" aria-atomic="true">
    {message && <>
      <p title={message.body}><strong>{message.title}.</strong> <span className="wet-fire-body">{message.body}</span></p>
      <button type="button" className="surface" disabled={disabled} onClick={onDry}>Sécher et rallumer</button>
    </>}
  </div>;
}
