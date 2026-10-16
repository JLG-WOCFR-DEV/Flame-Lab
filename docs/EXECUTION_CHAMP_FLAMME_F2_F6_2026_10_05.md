# Exécution du champ flamme — F2 à F6 — 5 octobre 2026

F1 à F5 sont codés, avec preuves CPU et GPU locales distinctes. F6a existe
comme prototype **désactivé** : sa parité passe, sa gate de coût échoue.
F6b, les tuiles, n’est pas ouvert. Aucun preset n’active les effets.

Reprise ultérieure : [diagnostic du coût F6](./DIAGNOSTIC_COUT_CHAMP_FLAMME_F6.md).
La réduction actuelle utilise des groupes parallèles 8³ ; les mesures 4³
ci-dessous décrivent l’exécution historique du 5 octobre. La gate reste refusée.

La demande « enchaîne jusqu’à F6 » étend le mandat initial limité à F1.
Les interdits de la session F1 dans le [plan](./PLAN_CHATGPT_CHAMP_FLAMME_2026_10_05.md)
restent l’historique de ce lot. La gate Windows/Chrome/Edge/NVIDIA de la
roadmap active reste inchangée.

## Cycle GPU et rollback

Le module [volumeFlameOps.ts](../src/volume/engine/volumeFlameOps.ts) ajoute
trois textures R32F distinctes : `flameA` est la valeur épuisée lisible,
`flameB` le transport avant source/épuisement, `flameSource` l’injection du
sous-pas. Les trois sont enregistrées dans le lifecycle des textures de
l’engine. Initialisation, reset, restore et clear de timeline les effacent.
Un restore de velocity/dye ne restaure pas la flamme : ce champ transitoire
repart à zéro. Aucun format de scène ni bundle ne change.

Les estimations mémoire passent de 9 à 12 volumes : six RGBA16F et six R32F.
Sur 64×64×128, les trois nouveaux scalaires ajoutent 6 MiB de stockage brut.
La grille, les 40 pas de rayon et l’échelle 0,42 restent inchangés.

Ordre d’un sous-pas :

1. Advection de vitesse, puis rotation F3 si sa force est positive.
2. Confinement existant et interactions existantes, sans changement de formule.
3. Divergence brute/finalisée, puis F4 si son taux est positif.
4. Le même Jacobi pair, puis la même projection.
5. Advection du dye, MacCormack seulement s’il était déjà demandé.
6. `volume/advect-flame`, avec la vitesse projetée ; interpolation manuelle à huit texels, sans fonctionnalité `float32-filterable`.
7. Resolve/source ou commit du dye existant. Une injection de température strictement positive écrit une source de flamme de 1 dans le fluide.
8. Sorties suie/chaleur seulement si nécessaires, commit du dye, puis `volume/finalize-flame`.

Les sorties suie/chaleur lisent `max(flameB, flameSource)` avant épuisement.
Les gains nuls ne dispatchent aucun pass de sortie dans le dye. Le canal B
du dye reste l’âge, le canal A reste le carburant visuel. `fireLifespan` et
`fuelReactionModel.ts` conservent leurs formules.

F3 lit `flameA` du sous-pas terminé précédent. Rodrigues tourne la vitesse
autour du gradient, avec angle `force × flame × dt`. Gradient nul : identité.
La rotation conserve la norme en arithmétique réelle ; le stockage RGBA16F
introduit un arrondi mesuré. La projection suivante conserve sa propre action.

F4 consomme la sortie **avant épuisement du sous-pas précédent**, encore
disponible dans `flameB`/`flameSource`. Ce décalage causal d’un sous-pas évite
une seconde projection. Pour viser une divergence positive, le RHS devient
`div(u*) - cible`, sans facteur `dt`. `pressureB`, scratch mort après la
finalisation du RHS, reçoit le résultat avant son commit vers `divergence`.
Le stencil et le budget du Jacobi restent ceux du solveur existant.
Un domaine fermé avec cible de moyenne positive ne devient pas un problème
de Poisson compatible : cette expérimentation ne certifie pas sa convergence
globale ni une conservation cut-cell.

Tous les effets et le transport sont opt-in. Valeurs initiales : `enabled=false`,
les quatre gains nuls, `shreddingPerSecond=0`, `activeBox=false`. Le transport
seul ajoute deux dispatches ; suie/chaleur deux ; F3 deux ; F4 deux.
Les gains GPU sont assainis et bornés à 10 000, la cible à 12 et la durée à
3 600 s. Cette enveloppe GPU n’est pas le domaine double-précision de l’oracle
CPU. La densité écrite en demi-précision sature à 65 504.

## Vues F5 et API transitoire

Les vues vivent dans [volumeRenderOps.ts](../src/volume/engine/volumeRenderOps.ts).
`flame` affiche la durée restante, avec repli sur la densité quand le champ
est désactivé. `vorticity` affiche la norme du rotationnel de `velocityA`,
calculé dans le shader par différences centrées en unités monde, en s⁻¹.
Ce n’est pas la vue existante `curl`, qui affiche le bruit.

La plage est un uniforme : 1 pour la flamme et 20 s⁻¹ pour le rotationnel,
avec le gain diagnostic existant. Les dérivées au bord utilisent le clamp
de texture ; cette vue est un diagnostic discret. Changer de vue réutilise
le même RenderPipeline. Aucun readback ne rejoint le rendu par frame.

Dans le navigateur de développement, après readiness du backend Volume3D :

```js
const api = window.__FLAME_LAB_TEST_API__;
api.setFlameOptions({ enabled: true }); // F2 seul, toutes les sorties nulles
api.setFlameDebugView('flame');
api.setFlameDiagnosticRanges({ flame: 1, vorticity: 20 });
api.setFlameDebugView('vorticity');
api.setFlameDebugView(null); // revient à la vue de scène
api.setFlameOptions({ enabled: false, activeBox: false }); // rollback
```

L’API passe par le handle impératif du viewport. Les uniformes, textures et
options expérimentales ne sont pas placés dans React state. Ils ne sont pas
sérialisés, ni conservés après recréation du backend. Aucun slider ni nouveau
preset. La source des presets et les médias de bibliothèque n’ont pas été
modifiés par cette tranche.

## Observations locales et limites

Adaptateur Apple/Metal-3, WebGPU non fallback, une grille 64×64×128, 120 pas
de 1/120, pression 2, rayon 40, échelle 0,42. Même source, seed, caméra et
temps simulé pour chaque paire. Torche : un seul disque avec les contrôles
Torche existants. Jet : capsule soutenue `flame-jet-fixture-v1`, seed 20261005,
rayon 0,35, longueur 5, origine (-3,2,0), direction +X.

Gains de fixture, **pas un preset livré** : durée 1 s, suie 0,8/s, cible 12,
tirage 5/s, expansion 3/s, rotation 0. Sorties seules et expansion seule ont
été exécutées séparément, puis combinées. Nombre de cellules où T > 0,1 :

| Source | Désactivé | Sorties seules | Expansion seule | Combiné |
| --- | ---: | ---: | ---: | ---: |
| Torche | 2 062 | 26 053 | 5 774 | 60 832 |
| Jet | 10 210 | 45 855 | 19 788 | 72 174 |

La forme et l’enveloppe chaude changent. Les captures Torche montrent un
panache beaucoup plus large ; le jet combiné atteint les bords et perd sa
lisibilité depuis cette caméra, avec de la fumée devant la vue. Ce n’est
pas une acceptation esthétique. Le rendu reste granuleux aux budgets fixés.
Ni hausse des budgets, ni suppression du champignon peint, ni activation de
MacCormack/confinement n’ont servi à obtenir ces différences.

Les snapshots collaboratifs ont fonctionné au début puis ont échoué malgré
réessais. Les exports canvas explicites de la fixture ont permis l’observation
du jet et des vues connues ; ce sont des captures de phase, pas par frame.

## F6a : parité acquise, coût refusé

[volumeFlameDomainOps.ts](../src/volume/engine/volumeFlameDomainOps.ts) calcule
sur GPU une boîte contenant densité positive et flamme positive. Le padding
est deux cellules plus le déplacement maximal projeté, arrondi vers
l’extérieur par axe. Une réduction par blocs 4³ limite les atomiques.
Croissance immédiate, contraction au cycle de 120 sous-pas retenus ; aucune
allocation de texture ni revoxelisation. Une entrée non finie force la boîte
pleine. La détection utilise les bits IEEE, car `x != x` a été simplifié sur
le GPU Metal lors du test NaN.

Les threads sont encore dispatchés sur la grille dense : la boîte évite les
lectures/interpolations coûteuses hors support, puis écrit zéro. Les autres
champs et la pression restent denses. Il s’agit d’une première expérimentation
sur le champ neuf, pas d’un solveur clairsemé complet. Deux petits buffers
de bornes sont gérés par le renderer ; Three r185 exige ici une capacité de
deux structs pour conserver l’accès tableau `element(0)`.

Sur 16×16×32 puis 64×64×128 : bornes GPU égales à l’oracle CPU, transport
dense/sous-boîte bit-identique, croissance, contraction, reset et repli NaN
passés. Les campagnes complètes Torche et jet donnent aussi un écart maximal
de **0** sur la flamme et les quatre canaux du dye, après les 120 sous-pas.

Mesure de phase répétée, ordre dense/boîte alterné, huit séries de trente
soumissions, après préchauffage, avec fin de queue explicite :

| Chemin | Médiane locale par pas |
| --- | ---: |
| Transport dense | 0,133 ms |
| Réduction + bornes + transport sous-boîte | 0,295 ms |

Ratio **2,21×**. La première mesure séparée était aussi défavorable.
Ces valeurs incluent l’encodage CPU et la fin de queue ; ce ne sont ni des
timestamps GPU isolés ni une mesure de FPS. Les trois dispatches de suivi
coûtent davantage que les interpolations évitées dans cette fixture.

**Décision : ne pas promouvoir F6a.** `activeBox=false` reste le défaut et le
rollback. La gate de baisse du coût de la roadmap IA échoue ; le domaine
clairsemé par tuiles F6b n’a pas de preuve d’opportunité et n’est pas codé.
Le prototype reste accessible uniquement pour reproduire cette comparaison.

## Tests et reproduction

Sous Node **22.16.0** :

- Avant F2 : `validate:project` échoue au blocage F1 connu, import TypeScript
  du test de présentation bois. Ajout de strip-types à cette seule commande.
  Validation complète après ce déblocage : **PASS**.
- `validate:project` après F2 corrigé, après F3 et après F4 : **PASS**.
  Le premier passage F2 a révélé le mock restore à compléter pour le clear
  transitoire ; corrigé et relancé.
- `validate:project` après F5 : **PASS**. Les labels transitoires ont été
  retirés du fichier de presets avant cette clôture ; ses empreintes et
  captures restent intactes.
- `validate:project` après le prototype F6 : **PASS** avant les derniers
  ajouts de rapport/tests ; le passage final est consigné dans la clôture.
- `flame-field:behavior` : **PASS**, 18 groupes. `flame-shredding:behavior` :
  **PASS**, 500 rotations/normes/axes et cas dégénérés.
  `flame-expansion:behavior` et `flame-active-box:behavior` : **PASS**.
- Ordonnanceur, API transitoire, pipeline conservé et restore : **PASS**.
  `typecheck` : **PASS**.
- `rigid-motion:check` et `rigid-motion:behavior` après F4 : **PASS** CPU/source.
- `npm run build` : **PASS**, avec l’avertissement connu des chunks > 500 kB.
- React Doctor sur changements : **83/100**, deux avertissements dans
  `ViewportCaptureWizard.tsx` et `ViewportToolbarTools.tsx`, hors de ce diff.
  Aucun constat sur les ajouts de cette tranche.

Les phases GPU sur 16×16×32 valident : 120 pas, rollback dye bit-identique,
durée zéro, translation d’une demi-cellule (erreur 5,6×10⁻⁸), sorties avant
épuisement, absence de refroidissement, plafond 12, rotation et gradient nul,
cible indépendante de dt, poussée vers l’extérieur et source réelle du resolve.
Erreur de norme après stockage RGBA16F : 0,00387 pour une norme 5.
Résidu de durée en R32F au pas 120 : 6,17×10⁻⁷ ; ce n’est pas la tolérance
double-précision de l’oracle CPU. Aucune erreur GPU non capturée dans les
exécutions finales.

Fixture : [flame-field-gpu.html](../scripts/fixtures/flame-field-gpu.html),
avec scripts de [preuves locales](../scripts/fixtures/flame-field-probes.mjs),
[domaine](../scripts/fixtures/flame-domain-probes.mjs) et
[formes](../scripts/fixtures/flame-shape-campaign.mjs).
Sur le serveur Vite géré par Portly, ouvrir
`/scripts/fixtures/flame-field-gpu.html?small=1`, puis appeler explicitement
`runFlameFieldProbes()` et `runFlameDomainProbes()`.
Sans `small=1`, `benchmarkFlameDomain()` reproduit le coût sur 64×64×128.

Le serveur Vite local a rencontré un blocage de résolution de fichiers dans
les processus lancés par Portly. Une fixture compilée a été servie par un
serveur statique Portly pour terminer les preuves. Les validations/builds
bornés suivants ont tourné au terminal, sans serveur persistant hors Portly.
Les rapports bruts et exports de phase sont dans
`artifacts/flame-field-2026-10-05/`, dossier ignoré par Git.

Non exécutés : campagne Windows/NVIDIA, matrice 8×2, qualification physique,
convergence d’une source d’expansion en domaine fermé, calibration esthétique
des gains, captures de bibliothèque, activation automatique des effets,
port Slang et tuiles F6b. Aucun commit ni paquet livrable ; le manifeste n’est
pas régénéré pour cette expérimentation.

Clôture : sous Node **22.16.0**, le passage final de
`npm run validate:project`, puis `npm run typecheck`,
`npm run rigid-motion:check` et `npm run rigid-motion:behavior` est **PASS**
(chaîne terminée avec le code 0). Le build de production est **PASS**.
F1–F5 sont implémentés ; F6 reste un prototype opt-in, désactivé par défaut,
dont la parité locale est vérifiée mais dont la gate de coût est rejetée.
