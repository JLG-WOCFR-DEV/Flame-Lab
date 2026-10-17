# Multi-émetteurs et timeline fixe

## Invariants

Le backend Volume3D respecte les invariants suivants :

```text
0 ≤ nombre d’émetteurs ≤ 8
0 ≤ enveloppe ≤ 1
Σ points alloués ≤ capacité du profil
points alloués à une source ≤ points demandés
une seule résolution atomique par sous-pas
aucun readback applicatif par frame
```

## État d’un émetteur

Un émetteur regroupe trois catégories de données.

### Géométrie

```text
root Object3D
catalogue de primitives
sélection combustible
boîte monde
centre, rayon, position précédente
```

### Émission

```text
smokeDensity
temperature
surfaceEmissionRate
surfaceSampleCount
motionBoost
windStrength
autoRotate
```

### Temps

```text
lifecycle
envelope
ignitionDuration
extinctionDuration
timelineEnabled
igniteAt
extinguishAt
timelineIgniteTriggered
timelineExtinguishTriggered
```

## Machine d’états

```mermaid
stateDiagram-v2
    [*] --> off
    off --> igniting: ignite
    igniting --> burning: envelope = 1
    burning --> extinguishing: extinguish
    extinguishing --> off: envelope = 0
    extinguishing --> igniting: ignite
    igniting --> extinguishing: extinguish
```

Les commandes de sens opposé conservent l’enveloppe courante. Une source à 42 % d’extinction reprend donc son allumage depuis 42 %.

## Ordre temporel

La boucle utilise :

```text
SIMULATION_STEP = 1 / 120 s
MAX_SIMULATION_STEPS = 4
```

Pour chaque sous-pas :

```text
nextTime = simulationTime + SIMULATION_STEP
→ déclencher les événements planifiés
→ avancer les enveloppes
→ mettre à jour les uniforms
→ définir simulationTime = nextTime
→ mettre à jour les transformations temporelles
→ encoder la simulation
```

Cette séquence garantit qu’un événement à `t = 2.0 s` est appliqué avant l’encodage du premier sous-pas dont la date atteint ou dépasse `2.0 s`.

## Pause et suspension

- `paused` arrête l’avancement de la timeline et du solveur ;
- un onglet masqué réinitialise l’accumulateur de temps écran ;
- aucune accumulation massive n’est rattrapée au retour ;
- le temps abandonné est comptabilisé dans les métriques ;
- les commandes manuelles restent applicables pendant la pause.

## Reset

Le reset :

1. vide les champs, la pression et l’accumulateur ;
2. remet `simulationTime` à zéro ;
3. désarme l’événement global de clear ;
4. remet les triggers individuels à faux ;
5. place les sources programmées dans `off` ;
6. place les sources non programmées dans `burning` ;
7. conserve modèles, sélections, paramètres et transformations.

Le reset ne recrée ni le `GPUDevice`, ni les textures, ni les buffers partagés.

## Allocation des points

La capacité vient du profil qualité. L’algorithme de water-filling déterministe traite les demandes dans un ordre stable :

```text
sources sans surface → 0
si somme ≤ capacité → demande exacte
sinon → part minimale lorsque possible
       → distribution proportionnelle du reliquat
       → résolution déterministe des restes
```

Le repacking écrit chaque bloc à un offset distinct. Le shader reçoit `uSampleOffset` et `uSampleCount`; `instanceIndex` est donc converti en index global du buffer.

## Accumulation

Tous les émetteurs écrivent dans le même accumulateur :

```text
voxel
├── atomic<uint> density
└── atomic<uint> temperature
```

Les contributions flottantes sont multipliées par `250 000`, converties en entier et additionnées atomiquement. La passe de résolution reconvertit les valeurs, remet les atomiques à zéro et combine les apports avec le champ advecté.

Les maxima de l’interface restent sous la borne `uint32` même dans le cas pessimiste où tous les points aboutissent au même voxel.

## Publication vers React

Le moteur publie la scène descriptive environ deux fois par seconde avec les métriques. Cela permet de mettre à jour :

- badges de lifecycle ;
- enveloppes ;
- temps de timeline ;
- nombre de sources actives ;
- vitesses et boîtes ;
- allocations de points.

Aucun tableau voxel n’est envoyé à React.

## Tests

```bash
npm run multi-emitter:check
npm run multi-emitter:behavior
```

Le contrôle statique vérifie les contrats d’intégration. Le test comportemental vérifie l’allocation, la sanitisation et les transitions d’enveloppe.


## Explosion visuelle ponctuelle

Le bouton **Boum** et la touche **B**, dans le viewport d’édition, enregistrent
un événement sur la sélection au prochain pas simulé. Un champ en cours de
saisie ou une boîte de dialogue conserve le clavier. La liste sous les outils
montre les temps enregistrés et permet d’effacer les Boum ; undo/redo porte sur
cette intention auteur et réinitialise les champs selon le contrat historique.

Chaque événement multiplie le débit de la source par six durant 0,25 s, ajoute
une impulsion radiale, 120 étincelles déterministes et un flash. Le lifecycle
reste inchangé : le geste n’allume pas durablement une source arrêtée. Les
événements se rejouent au redémarrage et à l’export animé, indépendamment du
calendrier historique d’allumage/arrêt. Deux événements superposés plafonnent le
multiplicateur à six. La liste est bornée à 32 événements par émetteur.

Les huit forces partagées gardent la priorité aux auteurs. Seule une temporaire
est recyclée ; huit forces auteur refusent un nouveau Boum. Au pas de
déclenchement d’un événement déjà inscrit, ce quota empêche l’ajout de
l’impulsion et des étincelles ; débit et flash restent neutralisés tant qu’il
est plein. Les particules déjà nées poursuivent leur vie. Il s’agit d’un effet
VFX prescrit, sans souffle explosif physique ni couplage thermique.
Le [document 11](./SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md) conserve la timeline.
