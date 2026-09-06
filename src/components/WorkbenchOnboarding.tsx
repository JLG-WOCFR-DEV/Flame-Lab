import { useRef, useState } from 'react';
import { useNativeDialog } from '../hooks/useNativeDialog';

const STEPS = [
  {
    id: 'transport',
    title: 'Temps',
    body: 'Pause, vitesse et 60 Hz sont en haut. Espace = pause. Annuler / cadrage : pilule translucide en bas du viewport.',
  },
  {
    id: 'rail',
    title: 'Panneau',
    body: 'Le rail change de métier. En Création, Labo et Solveur restent cachés.',
  },
  {
    id: 'mode',
    title: 'Créa / Labo',
    body: 'L bascule le mode. Les diagnostics GPU restent en Labo.',
  },
] as const;

export interface WorkbenchOnboardingProps {
  onDismiss: () => void;
}

/**
 * One-shot coach (A6). Native <dialog> but modeless (`show`, not showModal):
 * a modal trap would steal Espace/pause and the viewport.
 */
export function WorkbenchOnboarding({ onDismiss }: WorkbenchOnboardingProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [index, setIndex] = useState(0);
  const step = STEPS[index] ?? STEPS[0];
  const last = index >= STEPS.length - 1;
  useNativeDialog(dialogRef, 'modeless');

  return (
    <dialog
      ref={dialogRef}
      className="workbench-onboarding"
      aria-labelledby="workbench-onboarding-title"
      aria-describedby="workbench-onboarding-body"
    >
      <p className="workbench-onboarding__kicker">
        {index + 1} / {STEPS.length}
      </p>
      <h2 id="workbench-onboarding-title">{step.title}</h2>
      <p id="workbench-onboarding-body">{step.body}</p>
      <div className="workbench-onboarding__actions">
        <button type="button" className="text-button" onClick={onDismiss}>
          Passer
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={() => {
            if (last) onDismiss();
            else setIndex((current) => current + 1);
          }}
        >
          {last ? 'Compris' : 'Suivant'}
        </button>
      </div>
    </dialog>
  );
}
