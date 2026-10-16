# Plan d’exécution — champ flamme — 5 octobre 2026

Mandat initial : F1 seulement. Mandat étendu le 5 octobre 2026 par
« enchaîne jusqu’à F6 ». **F1 à F5 codés et testés ; F6a prototype désactivé,
gate de coût refusée ; F6b non ouvert.** Les sections 1 à 9 décrivent la
session F1 historique ; la section 10 fixe les contrats suivants.

Résultat courant : [exécution F2–F6](./EXECUTION_CHAMP_FLAMME_F2_F6_2026_10_05.md).
Reprise F6 : [réduction parallèle et gate de coût](./DIAGNOSTIC_COUT_CHAMP_FLAMME_F6.md).
Contexte : [roadmap Fire Pro/Houdini](./ROADMAP_FLAMME_FIREPRO_HOUDINI_2026_10_05.md)
et [IA/effort](./ROADMAP_CHAMP_FLAMME_IA_EFFORT_2026_10_05.md).
Le blocage strip-types a été levé avant F2 et `validate:project` passe.
Cette tranche ne déplace pas la gate Windows
`0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## 1. Mission

Ajouter un oracle CPU pur du champ `flame` : une durée de vie restante,
sourcée en maximum, épuisée linéairement, avec trois sorties désactivables.
Aucune de ces sorties n’est branchée au GPU, au schéma, aux presets ou au
rendu.

F1 valide l’évolution locale d’une cellule ; l’advection spatiale sera F2.
Le module décrit une comptabilité visuelle. Il ne décrit pas une combustion,
un transport d’oxygène, une pyrolyse, ni une extinction physique.

## 2. Lire avant d’écrire

Dans cet ordre, puis s’arrêter :

1. `AGENTS.md` — invariants, une intention, rollback, pas de readback par frame.
2. `docs/ROADMAP_FLAMME_FIREPRO_HOUDINI_2026_10_05.md` — pourquoi ce lot existe.
3. Ce fichier, en entier.
4. `src/volume/jetBuoyancyHold.ts` et `scripts/test-jet-buoyancy-hold.mjs` — modèle de module pur et de test.
5. `src/interactions/fuelReactionModel.ts` — à ne pas modifier. Le commentaire y parle déjà d’un « flame field » pour dire la chaleur qui allume le carburant du canal A. Ce n’est pas le champ à créer. Les seuils `0.001` et `0.02` restent ceux de ce fichier.
6. `src/volume/volumeEngineConstants.ts` — `SIMULATION_STEP` vaut `1/120`.

Ne pas relire les posts, Houdini, ni la roadmap d’expérience pour changer
les formules de la section 4. Ne pas ouvrir `VolumeFireEngine.ts` pour y
ajouter un pass.

Node : `22.16.0`, via `nvm use` si le shell est plus récent. Le dépôt peut
être sale. Ne pas commit, ne pas reset, ne pas ranger le travail déjà présent.

## 3. Interdits de cette session

- `src/volume/VolumeFireEngine.ts`, `src/volume/engine/**`, les shaders, les presets, `volumeControlConfig.ts`, le schéma de scène, les bundles, les médias `public/effect-library/**`.
- Toute dépendance vers `three`, React, le carburant, ou l’engine, depuis le module neuf.
- Un slider, une clé de contrôle, une migration, un bump de `schemaVersion`.
- Hausser les pas de rayon, l’échelle de rendu, ou la grille.
- Une capture Electron, une campagne GPU, la gate Windows, une matrice 8×2.
- Recycler `dye.b` (`age`). C’est une horloge au texel le plus proche. MacCormack ne la corrige pas. F2 ne la recycle pas non plus.
- Confondre `fireLifespan` avec cette durée de vie. `fireLifespan` refroidit `dye.g`. Il reste.
- Une expansion négative, un remap en rampe, ou des valeurs copiées depuis l’interface de Fire Pro.
- Modifier `applyFuelReaction` pour « brancher » la flamme.

Si le test ne passe qu’en changeant un de ces points, s’arrêter et le rapporter.

## 4. Contrat

Fichier : `src/volume/flameField.ts`.

Identifiant versionné, à épingle dans le test :

```ts
export const FLAME_FIELD_METHOD = 'advected-flame-lifetime-outputs-v1' as const;
```

Constantes :

| Nom | Valeur | Rôle |
| --- | --- | --- |
| `FLAME_MAX` | `1` | plafond après le maximum de source |
| `FLAME_REFERENCE_LIFESPAN_SECONDS` | `1` | durée de référence des tests, pas un preset |
| `FLAME_TEMPERATURE_MAX` | `12` | même plafond que `dye.g` aujourd’hui |
| `FLAME_MAX_DELTA_SECONDS` | `1 / 30` | même plafond de pas que `fuelReactionExtent` |

`FLAME_OUTPUTS_OFF` est l’objet de gains nuls. C’est le rollback fonctionnel :
la durée de vie évolue, la densité et la température restent celles de
l’entrée assainie, et la divergence vaut zéro. Exporter cet objet avec les
quatre gains à zéro, typé `Readonly<FlameOutputGains>` et gelé par `Object.freeze`.

```ts
export interface FlameCellState {
  flame: number;
  density: number;
  temperature: number;
}

export interface FlameOutputGains {
  /** Densité ajoutée par seconde au sommet de la parabole, flamme = 0.5. */
  smokePerSecond: number;
  /** Cible de température, unités du modèle, quand la flamme vaut 1. */
  heatTarget: number;
  /** Taux du tirage, en 1/s. Zéro : pas de tirage. */
  heatStrengthPerSecond: number;
  /** Divergence cible quand la flamme vaut 1, en 1/s. Ce n’est pas une vitesse. */
  expansionPerSecond: number;
}

export interface FlameStepResult extends FlameCellState {
  divergence: number;
}

export function stepAdvectedFlame(input: {
  state?: Partial<FlameCellState> | null;
  source?: number;
  deltaSeconds?: number;
  lifespanSeconds?: number;
  gains?: Partial<FlameOutputGains> | null;
}): FlameStepResult;
```

Pas de classe, pas d’état mutable de module, pas d’allocation conservée entre appels.
Ne muter ni `state` ni `gains`. Chaque appel retourne un nouvel objet résultat.

### Assainissement

Chaque entrée non finie devient la valeur neutre. Ne jamais propager `NaN`.
Une propriété absente vaut zéro ; `state` et `gains` absents ou nuls sont
traités comme des objets vides. La durée de référence des tests n’est pas
une durée par défaut : une durée absente saute l’épuisement.

- `flame` et `source` : finis, puis bornés à `[0, FLAME_MAX]`, sinon `0`.
- `density` : finie, puis `max(0, density)`, sinon `0`.
- `temperature` : finie, puis bornée à `[0, FLAME_TEMPERATURE_MAX]`, sinon `0`.
- `deltaSeconds` : fini, puis borné à `[0, FLAME_MAX_DELTA_SECONDS]`, sinon `0`.
- `lifespanSeconds` : finie et strictement positive, sinon l’épuisement est sauté. Une durée nulle ou négative ne remet pas le champ à zéro.
- Chaque gain : fini et `≥ 0`, sinon `0`. Une expansion négative demandée devient `0`.

### Pas

`present` est le maximum de la flamme assainie et de la source assainie.
C’est la fusion **maximum** : réinjecter ne dépasse pas `FLAME_MAX` et
n’empile pas.

Épuisement, seulement si la durée est valide et `dt > 0` :

```text
aged = max(0, present - dt / lifespan)
```

Sinon `aged = present`. Une valeur `f` met `lifespan * f` secondes à atteindre
zéro quand la source reste nulle. Ce n’est pas une décroissance exponentielle.

Les sorties lisent `present`, puis le résultat stocke `aged`.

Suie. La parabole vaut `0` à `0` et à `1`, et `1` à `0.5` :

```text
sootShape = present * (1 - present) * 4
density = min(Number.MAX_VALUE, density + smokePerSecond * sootShape * dt)
```

À `dt = 0` ou gain nul, retourner directement la densité assainie. La saturation
protège l’addition de valeurs finies extrêmes ; elle ne définit pas un plafond
artistique ou physique. Tester le cas `density = Number.MAX_VALUE`, gain
`Number.MAX_VALUE`, `present = 0.5`, `dt = 1/30` : sortie finie, saturée.

Chaleur, mode tirage. La réaction peut chauffer. Elle ne refroidit pas.

```text
target = min(FLAME_TEMPERATURE_MAX, heatTarget * present)
si target > temperature et heatStrengthPerSecond > 0 et dt > 0 :
  alpha = 1 - exp(-heatStrengthPerSecond * dt)
  temperature = temperature + (target - temperature) * alpha
temperature = min(FLAME_TEMPERATURE_MAX, max(0, temperature))
```

Divergence cible, un taux, pas un incrément :

```text
divergence = expansionPerSecond * present
```

Elle n’est pas multipliée par `dt`. À `dt = 0`, la divergence annoncée reste
celle de `present`. La densité et la température, elles, ne bougent pas.
La source peut néanmoins rafraîchir `flame` à `dt = 0` ; ce n’est pas un
appel identité pour le champ flamme.

Gains tous nuls : `density` et `temperature` reviennent égales à l’état
assaini. Seule `flame` peut changer. `divergence` vaut `0`.

## 5. Tests

Fichier : `scripts/test-flame-field.mjs`.

Même forme que `scripts/test-jet-buoyancy-hold.mjs` : `node:assert/strict`,
import du module `.ts`, `console.log` final préfixé `[flame-field:behavior]`.

Assertions à écrire, pas une suite réduite à un exemple :

1. `FLAME_FIELD_METHOD` vaut exactement `advected-flame-lifetime-outputs-v1`.
2. Flamme `1`, source `0`, durée `1`, `dt = 1`, gains nuls → flamme `29/30` à `1e-9` près, densité et température inchangées, divergence `0`. Le résultat est identique à l’appel `dt = 1/30`. Avec durée `1/30`, ce même pas épuise la flamme à `0`.
3. `120` pas de `SIMULATION_STEP` (`1/120`), source `0`, durée `1`, flamme initiale `1`, gains nuls. Après `n` pas, l’écart à `max(0, 1 - n/120)` reste sous `1e-9`. Au pas `120`, la flamme est sous `1e-9`. Au pas `121`, elle reste à `0`.
4. Source `1` répétée. Départ `0`, durée `1/15`, `dt = 1/30`, gains nuls. Premier pas : flamme `0.5`. Deuxième pas, source encore `1` : flamme `0.5`, jamais au-dessus de `1`. Troisième pas, source `0.2` : `present` reste `0.5`, flamme stockée `0`. Source et flamme au-dessus de `1`, à `dt = 0`, sont plafonnées à `1`.
5. `source = NaN`, flamme `NaN`, densité `NaN`, température `Infinity` → résultat fini, flamme `0`, densité `0`, température `0`, divergence `0`.
6. Température `8`, `heatTarget = 2`, `heatStrengthPerSecond = 10`, `present = 1`, `dt = 1` → la température reste `8`.
7. Température `0`, `heatTarget = 4`, `heatStrengthPerSecond = 1000`, `dt = 1/30`, flamme `1` → la température est strictement supérieure à `3.9` et au plus `4`. Force `100` sur ce même pas → `4 * (1 - exp(-100/30))`, à `1e-9` près.
8. `heatTarget = 100`, température `0`, force `100`, `dt = 1/30`, flamme `1` → `12 * (1 - exp(-100/30))`, à `1e-9` près, et au plus `12`. Le résultat égale celui de `heatTarget = 12`. Une température d’entrée supérieure à `12` est assainie à `12`.
9. `smokePerSecond = 2`, `dt = 1/30`. Densité inchangée si la flamme présente vaut `0` ou `1`. Densité augmentée de `1/15` à `1e-9` près si la flamme présente vaut `0.5` (`2 * 1 * 1/30`). Vérifier aussi la symétrie des sorties à `0.25` et `0.75`.
10. `dt = 0`, `smokePerSecond = 5`, flamme `0.5` → densité inchangée. `expansionPerSecond = 3`, flamme `0.5` → divergence `1.5`.
11. `expansionPerSecond = -4` → divergence `0`. Flamme `0` et expansion `3` → divergence `0`. Flamme `1` et expansion `3` → divergence `3`.
12. Durée `0` ou `-1`, flamme `0.4`, source `0.2`, `dt = 1` → flamme `0.4`. Pas d’effacement.
13. Gains nuls, densité `2.5`, température `6` → ces deux valeurs reviennent telles quelles après assainissement. La flamme, elle, a diminué.
14. Deux appels identiques donnent des valeurs profondément égales dans deux objets distincts. Intercaler un appel différent ne change pas le résultat. Les objets d’entrée et de gains restent intacts ; `FLAME_OUTPUTS_OFF` est gelé.
15. Le fichier source du module ne contient pas `from 'three'`, `VolumeFireEngine`, ni `fuelReactionModel`. Le tester en lisant le fichier, pas en important ces modules.
16. `present = 0.5`, durée `1/30`, `dt = 1/30`, gain suie `2`, expansion `3` → flamme retournée `0`, densité augmentée de `1/15` et divergence `1.5`. Ce cas épingle la lecture de `present` avant épuisement.
17. À `dt = 0`, état flamme `0.2`, source `0.7`, expansion `3` → flamme `0.7`, divergence `2.1` à `1e-9` près, densité et température assainies intactes.
18. `state` et `gains` absents ou nuls, propriétés manquantes, pas négatif/non fini, durée absente/non finie et gains non finis : valeurs neutres selon le contrat, sorties toujours finies. Couvrir aussi la saturation de densité avec des entrées finies extrêmes.

Le test importe `SIMULATION_STEP` depuis `src/volume/volumeEngineConstants.ts`.

## 6. Brancher le script

Dans `package.json`, à côté de `jet-buoyancy:behavior` :

```json
"flame-field:behavior": "node --disable-warning=ExperimentalWarning --experimental-strip-types scripts/test-flame-field.mjs"
```

Dans la chaîne `volume:check`, après `npm run jet-buoyancy:behavior` :

```text
&& npm run flame-field:behavior
```

Ne pas l’ajouter à `scripts/check-volume3d.mjs`. Ce check épingle le source
de l’engine. F1 n’a pas de pass à y nommer. L’épinglage du nom de pass
attend F2.

`volume:check` est déjà dans `validate:static`, donc `npm run validate:project`
exécute le nouveau test. Ne pas créer une deuxième entrée dans `validate:project`.

## 7. Commandes

Avant et après l’édition, sous Node `22.16.0` :

```text
npm run validate:project
```

Pendant l’itération, le test seul suffit :

```text
npm run flame-field:behavior
npm run typecheck
```

Le typecheck est distinct : `validate:project` ne le lance pas dans cet arbre,
et `--experimental-strip-types` n’effectue pas de vérification des types.
Le rapport final sépare le test `flame-field:behavior`, `typecheck`,
`validate:project`, et tout ce qui n’a pas tourné. Ne pas écrire qu’un
rendu, une capture ou un GPU a été vérifié.

`docs:check` vérifie les liens. Si `validate:project` passe, ce check est
déjà inclus.

## 8. Documents après un test vert

Une fois `flame-field:behavior`, `typecheck` et `validate:project` réellement passés :

- Dans `docs/ROADMAP_FLAMME_FIREPRO_HOUDINI_2026_10_05.md`, remplacer la
  section « Prochain lot » par : F1 intégré, date, commande passée, et F2
  comme lot suivant. Citer l’identifiant `advected-flame-lifetime-outputs-v1`.
- Dans ce plan, une ligne en tête : F1 intégré, ou bloqué avec la raison.
- Ne pas réécrire `docs/ROADMAP_ACTIVE.md`. Le lien vers la roadmap flamme
  y est déjà. Ne pas y ajouter de résultat de test.
- Pas de ligne `CHANGELOG` tant que rien n’est visible pour l’utilisateur.

Si `validate:project` échoue sur un check déjà rouge avant l’édition,
le rapporter à part. Ne pas le « réparer » dans ce lot.

### Résultat de l’exécution F1 — 5 octobre 2026

Module [flameField.ts](../src/volume/flameField.ts),
test [test-flame-field.mjs](../scripts/test-flame-field.mjs) et branchement
npm réalisés. Le test est dans `volume:check`, juste après celui du maintien
de portance ; aucun pass GPU ne référence le module.

Sous Node `22.16.0` :

- `npm run flame-field:behavior` : **PASS**, 18 groupes de cas CPU, code `0`.
- `npm run typecheck` : **PASS**, code `0`.
- `npm run validate:project` avant : **FAIL**, code `1`, dans
  `wood-vfx:behavior`, `ERR_UNKNOWN_FILE_EXTENSION` pour un import `.ts`.
- `npm run validate:project` après : **FAIL**, code `1`, au même check et
  avec le même code d’erreur. Les checks architecture, volume (dont F1)
  et contrôles ont passé avant cet arrêt.
- `npm run docs:check` et `npm run package:check`, exécutés séparément après
  cet arrêt : **PASS**, codes `0`. Les 12 liens locaux des trois documents
  de la tranche ont aussi été vérifiés, ainsi que les deux seules entrées
  npm modifiées par F1.

La commande npm du test de présentation bois est lancée sans strip-types.
L’import signalé est `woodVfxSource.ts` avant et `materialPresets.ts` après ;
les deux appartiennent au graphe de ce test préexistant. Aucun de ces fichiers
ni leur commande n’a été modifié dans F1. La suite de la chaîne après cet
échec n’a pas été exécutée ; elle n’est pas déclarée verte.

Build, navigateur, GPU, performance, capture et campagne Windows/NVIDIA :
**non exécutés**. Pas de paquet livrable ni de régénération du manifeste.
F1 est disponible comme oracle local ; son statut « intégré » et l’ouverture
de F2 attendent la clôture globale prévue ci-dessus.

## 9. Arrêt

S’arrêter sans élargir le diff si :

- le gain nul ne peut pas laisser la densité et la température intactes ;
- un test exige de bouger `FUEL_REACTION_MINIMUM`, `FUEL_SPREAD_MINIMUM`, ou `fireLifespan` ;
- le seul emplacement qui compile est `VolumeFireEngine.ts` ;
- `architecture:check` ou `controls:check` exige un slider pour un module non référencé ;
- le résultat contient une valeur non finie sur un des cas de la section 5.

Le rollback de F1 est de retirer le module, le script et la clause
`flame-field:behavior`. Aucun état de scène ne dépend de ce module.

## 10. Contrats F2 à F6 — mandat étendu

Ces contrats ont guidé le mandat étendu. Les écarts de portée, le cycle causal
et le refus de promotion de F6a sont consignés dans le rapport d’exécution.

L’ordre de dispatch actuel, dans `encodeSimulationStep`
(`src/volume/engine/volumeSimulationStepOps.ts`), est :

1. `advectVelocityPass`
2. confinement de vorticité, seulement si la valeur dépasse l’epsilon, deux pass
3. injection de vitesse d’interaction, si une capsule est en attente
4. `divergenceRawPass`, `divergenceFinalizePass`
5. Jacobi, budget pair inchangé
6. `projectPass`, `advectDyePass`
7. MacCormack, opt-in, deux pass
8. émission, puis resolve, ou `combustFuelPass`, ou `commitAdvectedDyePass`

`dye` est `RGBA` : R densité, G température, B horloge `age`, A carburant.
Il est plein. La température est déjà bornée à `12` dans `volume/advect-dye`.

### F2 — transport GPU, sorties à zéro

Une texture scalaire ping-pong, détruite dans le même `dispose` que les
autres champs. Nom de pass : `volume/advect-flame`. Pas un cinquième canal
dans `dye`.

Le pass lit la vitesse déjà projetée, la même que `advectDyePass`, et appelle
la formule de la section 4. Les quatre gains sont des uniformes créés à zéro.
À zéro, le pass peut tourner sans écrire dans la densité ni la température.

La source en maximum s’écrit là où l’injection de température existante est
déjà strictement positive. L’amplitude écrite est `1`, pas un nouveau débit
d’artiste. Pas de slider.

Rollback : ne pas dispatché `volume/advect-flame`, et le rendu ignore la
texture. `check-volume3d.mjs` épingle le nom du pass et les gains par défaut
à zéro. L’épaule `cool-tongue-shoulder-v1` reste le chemin d’émission.

MacCormack ne corrige pas ce scalaire dans F2.

Preuve de lot : le test CPU reste vert, le check volume épingle les gains,
aucune capture bibliothèque. Une comparaison visuelle est un lot séparé.

### F3 — déchiquetage

Pass propre, après `advectVelocityPass`, avant `divergenceRawPass`. Il ne
fusionne pas avec `volume/vorticity-confine`.

La vitesse est tournée autour du gradient de flamme. Sa norme est conservée.
Le masque est la flamme. La force par défaut est `0` et ne dispatch pas.
`vorticityConfinement` reste à `0`. Le monter n’est pas le moyen d’obtenir
cet effet.

Rollback : force `0`.

### F4 — expansion dans la projection déjà là

Après `divergenceFinalizePass`, avant le premier Jacobi, ajouter la
divergence cible de F1. Pas un second solveur, pas un budget Jacobi neuf.
Le cône du lance-flammes et `horizontal-momentum-buoyancy-hold-v1` restent.
Ne pas retirer le champignon peint dans le même lot.

MacCormack reste opt-in. F4 ne l’active pas. Houdini coupe l’advection-reflection
quand une divergence de combustion est active. On ne « répare » pas F4 en
forçant MacCormack.

Rollback : divergence ajoutée forcée à `0`.

### F5 — vues

Dans `volumeRenderOps.ts`, à côté des vues `density`, `temperature` et `age` :
une vue flamme, et une magnitude de rotationnel calculée dans le shader
depuis la texture de vitesse. Pas de readback dans la boucle. La plage est
un uniforme.

Rollback : la vue retombe sur la densité.

### F6 — domaine

Interdit tant qu’une Torche et un jet n’ont pas changé de forme sous F2 et
F4, sur une observation locale explicite. Première marche : une sous-boîte
dans l’allocation dense actuelle, avec hystérésis. Seconde marche, seulement
si le coût vient des cellules vides : des tuiles. Pas de revoxelisation de
collision par frame. La grille Économe `64 × 64 × 128` et les budgets `40`
pas / échelle `0.42` restent.

Le stutter d’un réajustement trop fréquent est un critère d’arrêt : on
augmente l’hystérésis, on ne raccourcit pas le pas pour le masquer.
