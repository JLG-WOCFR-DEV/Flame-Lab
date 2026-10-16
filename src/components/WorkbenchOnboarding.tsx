import { useRef, useState } from 'react';
import { useNativeDialog } from '../hooks/useNativeDialog';

export type OnboardingWorkshop = 'volume' | 'flame' | 'liquid';

function stepsForWorkshop(workshop: OnboardingWorkshop) {
  if (workshop === 'liquid') {
    return [{
      id: 'first',
      title: 'Premier geste',
      body: 'Choisissez Eau, puis maintenez le pointeur dans le bac pour verser. Au clavier, les flèches déplacent la cible ; maintenez Espace ou Entrée pour verser lorsque le bac a le focus.',
    }, {
      id: 'observe',
      title: 'Observer et comparer',
      body: 'Pause arrête le bac ; Pas avance une étape. Visuel et Diagnostic montrent le même état. Capturer le bilan mesure cet état uniquement à votre demande.',
    }, {
      id: 'save',
      title: 'Conserver votre scène',
      body: 'Exporter scène sauvegarde sa configuration initiale. Quitter cet atelier réinitialise les champs au retour. Le modèle thermique et l’exemple de carburant restent expérimentaux.',
    }];
  }
  if (workshop === 'flame') {
    return [{
      id: 'first',
      title: 'Premier résultat',
      body: 'Réglez la flamme dans le panneau et observez le résultat. Espace = pause : arrêtez le mouvement pour examiner une forme.',
    }, {
      id: 'adjust',
      title: 'Ajuster la vue',
      body: 'Zoomez pour explorer un détail. Cadrage par défaut retrouve la vue de départ. Les vues A, B et C mémorisent vos cadrages.',
    }, {
      id: 'save',
      title: 'Garder une image',
      body: 'Le bouton caméra exporte un PNG de la vue affichée. Créa / Labo (L) permet de passer aux réglages détaillés lorsque vous en avez besoin.',
    }];
  }
  return [{
    id: 'first',
    title: 'Premier effet',
    body: 'Partez d’un effet de la bibliothèque, puis réglez la scène. Espace = pause.',
  }, {
    id: 'adjust',
    title: 'Façonner votre effet',
    body: 'Réglez la source sélectionnée, puis son apparence dans Rendu. Créa / Labo (L) donne accès aux réglages détaillés. Présentation dégage la vue pour regarder le résultat.',
  }, {
    id: 'save',
    title: 'Exporter votre création',
    body: 'Exporter propose une scène portable pour reprendre le travail, une image PNG ou un flipbook animé. Les champs simulés sont distincts du document de scène.',
  }];
}

export interface WorkbenchOnboardingProps {
  workshop: OnboardingWorkshop;
  onDismiss: () => void;
}

/**
 * One-shot coach (A6). Native <dialog> but modeless (`show`, not showModal):
 * a modal trap would steal Espace/pause and the viewport.
 */
export function WorkbenchOnboarding({ workshop, onDismiss }: WorkbenchOnboardingProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [index, setIndex] = useState(0);
  const steps = stepsForWorkshop(workshop);
  const step = steps[index] ?? steps[0];
  const last = index >= steps.length - 1;
  useNativeDialog(dialogRef, 'modeless');

  return (
    <dialog
      ref={dialogRef}
      className="workbench-onboarding"
      aria-labelledby="workbench-onboarding-title"
      aria-describedby="workbench-onboarding-body"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      }}
    >
      <p className="workbench-onboarding__kicker">
        {index + 1} / {steps.length}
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
