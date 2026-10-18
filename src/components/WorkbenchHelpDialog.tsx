import {
  useEffect,
  useRef,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useNativeDialog } from '../hooks/useNativeDialog';
import type { OnboardingWorkshop } from './WorkbenchOnboarding';
import { WorkshopQuickHelp } from './WorkshopQuickHelp';

export interface WorkbenchHelpDialogProps {
  open: boolean;
  onClose: () => void;
  workshop: OnboardingWorkshop;
  onReplayOnboarding: () => void;
  onReplayWelcome?: () => void;
}

export function WorkbenchHelpDialog({ open, ...props }: WorkbenchHelpDialogProps) {
  if (!open) return null;
  return <WorkbenchHelpDialogContent {...props} />;
}

function WorkbenchHelpDialogContent({ onClose, workshop, onReplayOnboarding, onReplayWelcome }: Omit<WorkbenchHelpDialogProps, 'open'>) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  useNativeDialog(dialogRef, 'modal');

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const onDialogClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      id="workbench-help-dialog"
      ref={dialogRef}
      className="workbench-help"
      aria-labelledby="workbench-help-title"
      aria-describedby="workbench-help-intro"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={onDialogClick}
    >
      <article className="workbench-help__dialog">
        <header className="workbench-help__header">
          <div>
            <h2 id="workbench-help-title">{workshop === 'liquid' ? 'Comprendre les liquides' : workshop === 'flame' ? 'Comprendre la flamme 2D' : 'Comprendre Flame Lab'}</h2>
            <p id="workbench-help-intro">
              {workshop === 'liquid' ? 'Un bac expérimental pour verser, observer et comparer. Le modèle froid et le modèle thermique sont distincts ; leurs résultats ne sont pas une validation physique.' : <>
              Flame Lab est un laboratoire WebGPU pour composer et inspecter des flammes et de
              la fumée en 2D ou en 3D. Il privilégie l’interactivité et le rendu ; ce n’est pas
              un outil de sécurité incendie.
              </>}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="workbench-help__close"
            onClick={onClose}
          >
            Fermer
          </button>
        </header>

        <div className="workbench-help__body">
          {workshop !== 'volume' ? <WorkshopQuickHelp workshop={workshop} /> : <>
          <section className="workbench-help__section workbench-help__section--start">
            <h3>Prendre en main</h3>
            <ul>
              <li><strong>3D</strong> compose un volume ; <strong>2D</strong> aide à étudier le solveur.</li>
              <li><strong>Safe</strong> vise l’interactivité. Équilibré, Référence et Cinéma augmentent progressivement le coût.</li>
              <li><strong>Simple</strong> garde sept réglages de feu, vent et qualité ; <strong>Expert</strong> ouvre tous les réglages et diagnostics. <strong>L</strong> bascule entre les deux ; <strong>P</strong> et <strong>⌘K</strong> restent accessibles dans les deux modes.</li>
              <li><strong>Pause</strong> arrête le temps simulé. Réinitialiser vide les champs, sans supprimer la scène.</li>
            </ul>
          </section>

          <section className="workbench-help__section workbench-help__section--interactions">
            <h3>Interagir avec les objets</h3>
            <ul>
              <li><strong>I</strong> place le focus sur Sélection, Allumer, Eau et Combustible ; les flèches parcourent les outils.</li>
              <li><strong>Option + glisser</strong> ou le clic secondaire déplace temporairement la caméra.</li>
              <li><strong>Appliquer à la sélection</strong> offre une alternative clavier et VoiceOver au geste libre sur le viewport.</li>
              <li>En mode <strong>Visuel</strong>, eau et combustible créent un effet local puis ajustent la source entière : aucune extinction ni réaction chimique physique n’est revendiquée.</li>
              <li><strong>Matériau</strong> et <strong>Réactif</strong> sont en préparation. Une scène qui les demande conserve ce choix ; l’inspecteur distingue le modèle demandé du modèle actif.</li>
            </ul>
          </section>

          <section className="workbench-help__section workbench-help__section--flow">
            <h3>De l’émetteur à l’image 3D</h3>
            <ol className="workbench-help__flow">
              <li>
                <span aria-hidden="true">1</span>
                <p><strong>Injection</strong> — l’émetteur ajoute de la fumée et un scalaire de chaleur près de sa surface.</p>
              </li>
              <li>
                <span aria-hidden="true">2</span>
                <p><strong>Transport</strong> — la vitesse emporte le contenu ; flottabilité, vents et tourbillons sculptent le panache.</p>
              </li>
              <li>
                <span aria-hidden="true">3</span>
                <p><strong>Pression</strong> — une projection réduit la divergence pour approcher un fluide incompressible.</p>
              </li>
              <li>
                <span aria-hidden="true">4</span>
                <p><strong>Obstacles</strong> — les solides voxelisés ferment partiellement des faces et redirigent l’écoulement.</p>
              </li>
              <li>
                <span aria-hidden="true">5</span>
                <p><strong>Raymarch</strong> — le rendu traverse le volume ; densité, absorption et émission produisent fumée et lumière.</p>
              </li>
            </ol>
          </section>

          <section className="workbench-help__section workbench-help__section--physics">
            <h3>Pourquoi une vraie flamme bouge</h3>
            <p>
              Un combustible réagit avec un oxydant, libère de la chaleur et produit des gaz,
              parfois de la suie. Les gaz chauds, moins denses à pression comparable, montent et
              entraînent l’air voisin. Turbulence et mélange créent le vacillement.
            </p>
            <p>
              La lumière vient notamment de la suie incandescente et d’espèces excitées. Flame
              Lab imite ce mouvement et cette apparence ; il ne résout pas la chimie de combustion.
            </p>
          </section>

          <aside className="workbench-help__limits">
            <h3>Ce que le modèle simplifie</h3>
            <ul>
              <li>La « température » simulée de 0 à 12 n’est pas exprimée en kelvins.</li>
              <li>La température corps noir en kelvins règle la couleur, pas l’énergie physique.</li>
              <li>Couper l’injection arrête la source ; le contenu restant refroidit et se dissipe. Ce n’est pas une extinction physique.</li>
              <li>Les collisions, apertures et modes avancés restent des approximations expérimentales.</li>
            </ul>
          </aside>
          </>}
        </div>

        <footer className="workbench-help__footer">
          {workshop === 'volume' && onReplayWelcome && <button type="button" className="secondary-button" onClick={onReplayWelcome}>Revoir l’accueil</button>}
          <button type="button" className="secondary-button" onClick={onReplayOnboarding}>Revoir la prise en main</button>
          {workshop === 'volume' && <>
          <strong>Repère performance</strong>
          <span>
            Ces mesures historiques ne certifient pas les sources actuelles.
            Safe vise l’interactivité (55 FPS p50, 20 ms p95 à 60 Hz). Sur ce Mac/Metal,
            un stationnaire Safe 5×20 s a été recertifié avec des intervalles rAF exacts :
            59,95 FPS p50 et 17,60 ms p95. La campagne V3 Safe 5× (premier geste, rafale,
            repos) est recertifiée : 59,95 FPS p50 et 17,5 ms p95 exact-raf, y compris au
            repos après rafale. Le débit réel dépend du GPU, de la fenêtre et de la scène ;
            ce n’est pas une mesure Windows/NVIDIA. La matrice huit scénarios n’a pas
            été rejouée.
          </span>
          </>}
        </footer>
      </article>
    </dialog>
  );
}
