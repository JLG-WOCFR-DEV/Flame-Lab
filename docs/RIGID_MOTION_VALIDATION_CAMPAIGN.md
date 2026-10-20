# Campagne de validation du mouvement rigide

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

Version active : **`0.6.6-alpha.3`**.

## Objet

Le mode `selected-rigid` dispose désormais d'une campagne automatisée, explicitement déclenchée par l'utilisateur, qui applique une trajectoire déterministe à un solide sélectionné puis répète le diagnostic de flux relatif à plusieurs phases du mouvement.

Les deux méthodes normatives sont :

```text
smooth-out-and-back-rigid-trajectory-v1
scripted-relative-wall-trajectory-campaign-v1
```

La trajectoire évolue selon le **temps simulé**, et non selon le framerate ou le temps mur. Elle suit une enveloppe lisse aller-retour :

\[
s(t)=\frac{1-\cos(2\pi C t/T)}{2}
\]

avec `T` la durée, `C` le nombre de cycles et `t` le temps simulé écoulé. La position et l'angle reviennent exactement à la pose initiale à la fin de chaque cycle. La dérivée analytique fournit la vitesse linéaire et la vitesse angulaire attendues.

## Préréglages

| Préréglage | Durée | Translation | Rotation | Usage |
|---|---:|---:|---:|---|
| `translation-slow` | 6 s | 1 unité sur X | aucune | déplacement lent |
| `translation-fast` | 3 s | 1,5 unité sur X | aucune | déplacement rapide |
| `rotation-slow` | 6 s | aucune | 50° autour de Y | rotation lente |
| `rotation-fast` | 3 s | aucune | 100° autour de Y | rotation rapide |
| `combined` | 6 s | 1 unité sur X | 60° autour de Y | translation et rotation combinées |

Les axes, amplitudes, durée, cycles et nombre d'échantillons restent modifiables par l'API étroite.

## Pipeline

```text
snapshot du document de scène
→ snapshot optionnel velocity/dye RGBA16F
→ mode selected-rigid + source selected-emitter
→ reconstruction forcée du champ de référence
→ reset optionnel des champs
→ warmup en temps simulé
→ démarrage de la trajectoire scriptée
→ mesures à plusieurs phases
   ├── warp de la SDF de référence
   ├── readbacks ponctuels velocity/dye/divergence
   ├── flux absolu u·n
   ├── flux relatif (u-u_wall)·n
   ├── fumée et vitesse dans le solide
   ├── divergence à l'interface
   └── suivi vitesse attendue/mesurée
→ capture PNG optionnelle près du pic de vitesse
→ retour à la pose initiale
→ restauration du document et des champs
→ rapport GO / GO conditionnel / NO-GO
```

Les **readbacks ponctuels** sont uniquement réalisés aux phases demandées par la campagne. Aucun readback n'est ajouté à la boucle par frame ou à chaque sous-pas.

## Échantillonnage

Pour `N` échantillons, les phases sont :

\[
\phi_i=\frac{i+1}{N+1}
\]

Le préréglage par défaut utilise sept mesures, ce qui couvre l'accélération, le voisinage de la vitesse maximale, le demi-tour, puis le trajet retour. Le moteur attend que le temps simulé atteigne chaque cible avant de lancer le diagnostic relatif à la paroi.

Chaque échantillon archive :

- la pose et les vitesses analytiques de la trajectoire ;
- la vitesse de paroi mesurée par le runtime ;
- l'erreur relative de suivi linéaire et angulaire ;
- la pénétration relative ;
- le flux entrant relatif ;
- la fumée dans la fraction solide ;
- la divergence `L∞` à l'interface ;
- les métriques CPU et GPU disponibles ;
- la révision collision et la révision de la pose de référence.

## Classification calibrée (macOS Metal)

La méthode de classification active est :

```text
calibrated-relative-wall-thresholds-macos-metal-v1
```

Baseline de calibration : campagne Balanced Chrome/Apple Silicon
`validation-artifacts/macos-m4-smoke-wallfix-20260804-033933/`
(après vitesses analytiques scriptées, cadre paroi renforcé et slip campagne 0,25).

L’ancienne méthode `provisional-relative-wall-thresholds-v1` (seuils 5 % / 1 / 25 %)
reste documentée comme historique uniquement.

Les échecs structurels produisent un `NO-GO` :

- nombre d'échantillons incomplet ;
- valeur `NaN` ou infinie ;
- changement de révision collision ou de pose de référence pendant la trajectoire ;
- échec de restauration de la scène.

Les dépassements suivants produisent un `GO conditionnel` :

- ratio maximal de pénétration relative supérieur à **12 %** ;
- fumée dans la fraction solide supérieure à **1 %** ;
- divergence `L∞` à l'interface supérieure à **3** ;
- erreur p95 de suivi de vitesse supérieure à **25 %**, calculée uniquement sur
  les échantillons dont la vitesse attendue est au-dessus du plancher
  `max(0,15 ; 20 % × pic de trajectoire)` ;
- timestamp queries GPU indisponibles ;
- capture PNG demandée mais non produite ;
- clamp de vitesse de paroi ou contrainte du mouvement par le domaine.

Ces seuils sont spécifiques à une baseline macOS Metal / Chrome Balanced. Une
calibration Windows 11 / NVIDIA reste une gate distincte. Ils ne constituent ni
un seuil CFD ni une validation de sécurité incendie.

## Sauvegarde et restauration

La campagne tente d'abord de capturer :

```text
document logique
+ assets importés
+ velocity RGBA16F
+ smoke/temperature/age RGBA16F
```

Si la préservation des champs échoue, elle peut poursuivre avec une sauvegarde logique seulement, en le signalant dans le rapport. À la fin, les contrôles globaux, les émetteurs, les transformations, les surfaces combustibles et les champs disponibles sont restaurés.

Le runtime utilise les gardes existantes : génération du backend, scope de ressources, opération exclusive et suppression des résultats tardifs.

## Capture et export

La capture est produite près de la phase `0,25`, où la dérivée de l'enveloppe est maximale pour un cycle. Le fichier JSON contient le SHA-256 et la taille du PNG.

Formats :

```text
rapport de campagne autonome  schemaVersion: 1
rapport runtime général       schemaVersion: 25
API navigateur                apiVersion: 10
profil runtime campagne lite  campaign-lite-safe-render-pressure-v2
profil runtime campagne gate  campaign-gate-wall-profile-v1
seuils Safe quality-aware     quality-aware-safe-perf-headroom-macos-metal-v1
snapshot agent                flame-lab-agent-debug-snapshot-v1
```

## Profils runtime de campagne

Pendant la campagne uniquement (puis restauration) :

| Profil | Identifiant | Effet |
|---|---|---|
| `lite` (défaut) | `campaign-lite-safe-render-pressure-v2` | Paroi + Jacobi **6** + **émission off** + plafonds rendu Safe (`raySteps≤12`, `renderScale≤0,45`, denoise off) |
| `gate` | `campaign-gate-wall-profile-v1` | Paroi relative (slip ≤ 0,25, wall coupling 1, Jacobi ≥ 8, bloom off, émission conservée) |

La trajectoire reste indexée par le temps simulé. `lite` réduit le **budget compute** (Jacobi + émission) et le rendu ; ce n’est plus purement « render only ».

### Seuils quality-aware (Safe)

Si la qualité grille est `safe` **et** que les options gardent les défauts calibrés Balanced, le rapport applique `quality-aware-safe-perf-headroom-macos-metal-v1` (track ≤ 1,75 · div ≤ 4 · pen ≤ 0,15). Cela évite de classer en GO conditionnel le bruit de grille Safe (combined mesuré ~1,66) alors que les checks structurels passent. Balanced conserve `calibrated-relative-wall-thresholds-macos-metal-v1`.

Query-string : `runtimeProfile=lite|gate` (alias `profile=`).

## Outils agent

```js
const snap = window.__FLAME_LAB_TEST_API__.dumpDebugSnapshot();
// snap.hints.headline / nextActions — diagnostic sans readback GPU
```

Hors navigateur :

```bash
node scripts/run-rigid-motion-campaign-browser.mjs --matrix smoke --profile lite --url http://127.0.0.1:4173
node scripts/analyze-rigid-motion-artifacts.mjs validation-artifacts/<run>/
# → agent-debug.json (runner) + agent-analysis.json (analyse)
```

## API navigateur

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const artifact = await window.__FLAME_LAB_TEST_API__.runRigidMotionCampaign({
  preset: 'combined',
  durationSeconds: 6,
  sampleCount: 7,
  warmupSeconds: 1.5,
  runtimeProfile: 'lite',
  preserveSceneFields: true,
  resetFieldsBeforeRun: true,
  capturePeakFrame: true,
});

console.log(artifact.report.outcome);
console.log(artifact.report.summary.relativePenetrationRatio.maximum);
console.log(artifact.report.summary.linearSpeedTrackingError.p95);
```

Le dernier rapport est publié dans :

```text
window.__FLAME_LAB_RIGID_MOTION_CAMPAIGN_RESULT__
flame-lab:rigid-motion-campaign-complete
```

L'API permet aussi le téléchargement du dernier JSON et du PNG associé.

## Commandes de validation

```bash
npm run rigid-motion-trajectory:behavior
npm run rigid-motion-campaign:check
npm run rigid-motion-campaign:behavior
npm run validate:project
```

Les tests couvrent :

- les cinq préréglages ;
- la normalisation des options ;
- l'aller-retour exact ;
- les vitesses analytiques ;
- la normalisation quaternion ;
- le résumé statistique ;
- les classifications GO, conditionnelles et NO-GO ;
- les seuils provisoires ;
- la restauration ;
- les contrats moteur, React, UI, API et rapport ;
- l'absence de readback de campagne dans la boucle par frame.

## Limites

Cette campagne valide le couplage cinématique relatif à une paroi rigide. Elle ne fournit pas encore :

- de cut-cell mobile géométriquement exact ;
- de couplage bidirectionnel fluide/solide ;
- de dynamique de corps rigide ;
- de plusieurs solides mobiles simultanés ;
- de redistribution conservative autour d'une paroi mobile ;
- de combustion fuel/O₂ ;
- de pyrolyse ou d'extinction physique.

La prochaine gate est :

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Elle doit exécuter les cinq préréglages sur les profils Safe, Balanced et Reference avec un cube fermé, une théière et un GLB fermé, puis archiver JSON, PNG, métriques CPU/GPU et un soak de dix minutes.
