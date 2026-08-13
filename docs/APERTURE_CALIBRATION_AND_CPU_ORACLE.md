# Calibration des apertures et oracle CPU

**Version active :** `0.6.6-alpha.3`  
**Statut :** implémentation statique et tests purs réussis ; exécution WebGPU réelle encore requise.

## 1. Objet du jalon

Le solveur Volume3D utilise un champ partagé construit en mode `sdf`, `geometric-supersampled` ou `geometric-contour`. Une petite cellule fluide est stabilisée par :

```text
V_stabilisé = max(V_f, minimumFluidFraction)
```

Le paramètre `minimumFluidFraction` améliore la robustesse, mais change localement l’équation de pression. Cette version ajoute donc :

1. trois préréglages explicites ;
2. un sweep automatisé déclenché par l’utilisateur ;
3. un rapport de comparaison et une recommandation heuristique ;
4. un oracle CPU de projection à coefficients variables ;
5. une préparation isolée du futur clipping géométrique.

## 2. Préréglages provisoires

| ID | Libellé | `minimumFluidFraction` | Usage envisagé |
|---|---|---:|---|
| `precise` | Précis | `0.02` | préserver les petites cellules lorsque le solveur et le GPU restent stables ; |
| `balanced` | Équilibré | `0.10` | valeur de travail par défaut ; |
| `robust` | Robuste | `0.20` | réduire les gradients extrêmes et les instabilités près des interfaces. |

Ils ne modifient que le clamp de fraction fluide. Ils ne sont pas des profils de qualité complets et restent provisoires jusqu’à la baseline navigateur.

Le code normatif se trouve dans :

```text
src/volume/apertureStabilization.ts
```

## 3. Sweep automatisé

La campagne compare par défaut :

```text
0.02, 0.05, 0.10, 0.20, 0.35
```

Les options sont assainies et limitées à douze seuils compris entre `0.02` et `0.50`.

### 3.1 Séquence

```text
capturer document de scène
→ capturer les champs RGBA16F si possible
→ installer la fixture choisie
→ construire le champ collision une fois
→ pour chaque seuil :
   ├── appliquer minimumFluidFraction
   ├── reset velocity/dye/pressure
   ├── warmup à temps simulé
   ├── fenêtre de mesure runtime
   ├── readback ponctuel velocity/dye/divergence
   ├── diagnostic de frontière
   └── enregistrer coût et qualité
→ restaurer scène et champs
```

La campagne utilise la fixture de baseline actuellement sélectionnée. Le cube fermé est le défaut, car il donne une interface solide simple et reproductible.

### 3.2 Métriques par seuil

- ratio d’échantillons présentant une vitesse normale entrante ;
- vitesse normale entrante moyenne et maximale ;
- estimation de flux normal entrant ;
- ratio de fumée dans la fraction solide ;
- divergence d’interface `L1`, `L2` et `L∞` ;
- cellules partiellement fluides ;
- cellules situées sous le clamp courant ;
- FPS p50 ;
- coût CPU simulation p95 ;
- coût GPU compute p95 lorsqu’il est disponible ;
- temps de simulation abandonné et frames en surcharge.

Aucun readback volumique n’est exécuté dans la boucle par frame. Les lectures ont lieu uniquement pendant une action explicite de calibration.

## 4. Recommandation heuristique

La stratégie `lowest-admissible-within-25-percent-v1` :

1. identifie le meilleur résultat fini pour la pénétration, la fumée interne et la divergence `L∞` ;
2. accepte les seuils restant dans une tolérance de 25 %, avec des planchers absolus ;
3. choisit le plus petit clamp admissible.

Si aucun seuil ne satisfait simultanément les trois contraintes, la stratégie `minimax-normalized-v1` minimise le pire ratio normalisé, avec une faible pénalité pour les clamps élevés.

Cette recommandation n’est ni universelle, ni scientifique, ni indépendante de la fixture. Elle sert à guider le réglage sur une combinaison donnée de navigateur, GPU, profil et scène.

## 5. Rapport et API navigateur

Le rapport autonome utilise :

```text
schemaVersion: 1
```

Il contient l’environnement, les options, chaque échantillon, la recommandation, les avertissements, les erreurs et le résultat de restauration.

L’API navigateur utilise désormais :

```text
apiVersion: 10
```

Exemple :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const artifact = await window.__FLAME_LAB_TEST_API__.runApertureCalibration({
  fixture: 'closed-cube',
  minimumFluidFractions: [0.02, 0.05, 0.10, 0.20, 0.35],
  warmupSeconds: 1.5,
  soakSeconds: 3,
  preserveSceneFields: true,
});

console.log(artifact.report.recommendedMinimumFluidFraction);
```

Le dernier résultat est exposé par :

```text
window.__FLAME_LAB_APERTURE_CALIBRATION_RESULT__
flame-lab:aperture-calibration-complete
```

## 6. Oracle CPU de pression

Le module :

```text
src/volume/aperturePressureOracle.ts
```

fournit une référence pure JavaScript/TypeScript pour de petites grilles :

- champs de fractions fluides ;
- ouvertures de faces X, Y et Z ;
- métrique anisotrope ;
- divergence manufacturée depuis une pression connue ;
- sweep Jacobi ;
- résidu de l’opérateur ;
- solveur itératif diagnostique ;
- suppression de la jauge moyenne ;
- barrières fermées ;
- poches isolées ;
- stabilisation des petites cellules.

Il vérifie l’opérateur à coefficients variables indépendamment de Three.js/TSL. Il ne mesure pas le comportement GPU, le multigrille, la précision des demi-floats ou le coût d’exécution.

Commande :

```bash
npm run aperture-oracle:behavior
```

## 7. Limites

- Le constructeur d’apertures (`sdf`, `geometric-supersampled` ou `geometric-contour`) fait partie du contexte de calibration et invalide un rapport provenant d’un autre mode ou d’un fallback différent.
- La fraction fluide reste heuristique.
- La campagne mesure une interface échantillonnée, pas une intégrale cut-cell exacte.
- La recommandation n’est pas transférable automatiquement à une autre scène.
- La restauration des champs est best effort ; le rapport indique si elle a échoué.
- Le runtime WebGPU réel n’a pas été exécuté dans l’environnement de génération.

Le constructeur contour actif est décrit dans [`GEOMETRIC_CONTOUR_SOLVER_APERTURES.md`](GEOMETRIC_CONTOUR_SOLVER_APERTURES.md). La référence polygonale indépendante est décrite dans [`GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`](GEOMETRIC_FACE_FRACTIONS_REFERENCE.md). L’opérateur courant reste décrit dans [`FACE_APERTURE_PRESSURE_PROJECTION.md`](FACE_APERTURE_PRESSURE_PROJECTION.md).


## Contexte et obsolescence

Le rapport conserve un contexte normalisé de calibration :

```text
profil et fixture
grille fluide et grille collision
dimensions et centre du domaine
itérations de pression
paramètres d’émission et d’écoulement
réglages de construction/réponse collision hors clamp balayé
```

Le contrôle d’obsolescence reconstruit ce même contexte à partir des réglages courants. Il n’utilise pas la `collisionRevision` temporaire de la fixture, car la scène utilisateur est restaurée après le sweep et recevrait nécessairement une autre révision. Une calibration fraîche reste donc applicable immédiatement après restauration, mais devient obsolète après une modification structurelle pertinente.
