# Architecture du jalon 0.3

## Ownership et cycle de vie

`FlameViewport` possède la durée de vie globale :

```text
FlameViewport
├── GPUAdapter / GPUDevice
├── WebGPURenderer(device)
├── FlameMacSolver(device)
│   ├── SimulationParams : 160 octets
│   ├── 13 pipelines principaux
│   ├── GpuCflController : 2 pipelines
│   ├── GpuMultigridPressureSolver : 5 pipelines
│   ├── champs MAC et scratch BFECC
│   └── outputTexture RGBA16F
├── ExternalTexture(outputTexture)
└── quad Three.js
```

L’ordre de destruction est explicite : boucle d’animation, observer de taille,
`ExternalTexture`, géométrie/matériau, renderer, solveur, puis `GPUDevice`.
Cette séquence évite qu’une ressource externe survive au device qui l’a créée.

## Ressources principales

| Ressource | Dimensions | Format | Organisation |
|---|---:|---|---|
| vitesse `u` | `769 × 768` | `r32float` | ping-pong, faces verticales |
| vitesse `v` | `768 × 769` | `r32float` | ping-pong, faces horizontales |
| scalaires | `768 × 768` | `rgba16float` | ping-pong : fuel, T, suie, O₂ |
| scratch BFECC `u` | `769 × 768` | `r32float` | aller + retour |
| scratch BFECC `v` | `768 × 769` | `r32float` | aller + retour |
| scratch BFECC scalaires | `768 × 768` | `rgba16float` | aller + retour |
| divergence | `768 × 768` | `r32float` | unique |
| rotationnel | `768 × 768` | `r32float` | unique |
| pression | sept niveaux | `r32float` | paire ping-pong par niveau |
| RHS grossier | niveaux 1–6 | `r32float` | résidu restreint |
| SDF | sept niveaux | `r32float` | un champ par niveau |
| maximum CFL | cinq niveaux | `r32float` | réduction jusqu’à `1 × 1` |
| sortie HDR | `768 × 768` | `rgba16float` | compute + sampling Three.js |

## Paramètres uniformes

Le buffer `SimulationParams` contient dix `vec4<f32>`, soit `160` octets :

```text
grid       width, height, 1/width, 1/height
time       dt demandé, temps, vitesse source, CFL cible
emitter    centre, largeur, débit fuel, température source
flow       flottabilité, confinement, vent, dissipation vitesse
chemistry  taux réaction, chaleur, refroidissement, dissipation scalaires
render     luminosité, absorption, vue diagnostic, réservé
obstacleA  mode, centre x, centre y, taille
obstacleB  aspect, angle, arrondi, réservé
solver     cycles V, pré-lissage, post-lissage, lissage grossier
numerics   plafond vitesse, limiteur actif, réservé, réservé
```

Les passes d’advection des faces ajoutent un second uniforme de `16` octets
contenant la direction temporelle (`+1` ou `-1`) et l’axe (`u` ou `v`).

## Construction des bind groups

Aucun bind group n’est reconstruit par image. Le solveur préconstruit :

- les deux états de vitesse ;
- les deux états scalaires ;
- les deux états de pression du niveau de base ;
- toutes les combinaisons nécessaires pour la composition ;
- les paires entrée/sortie de chaque niveau multigrille ;
- chaque étage de la pyramide CFL.

Les indices ping-pong de vitesse, scalaires et pression sont suivis séparément.

## Ordonnancement GPU

Chaque sous-pas :

1. écrit une seule fois `SimulationParams` avec `queue.writeBuffer()` ;
2. crée un `GPUCommandEncoder` ;
3. encode les passes compute ;
4. soumet un seul `GPUCommandBuffer` ;
5. laisse ensuite Three.js soumettre le rendu sur la même `GPUQueue`.

L’ordre FIFO de la queue garantit que le quad échantillonne la sortie après la
passe de composition. Aucune synchronisation CPU n’est introduite.

## Boucle temporelle

- pas demandé : `1/60 s` ;
- delta réel plafonné à `50 ms` ;
- maximum trois sous-pas par image ;
- accumulateur excédentaire borné pour éviter une spirale de rattrapage ;
- clamp CFL appliqué dans les kernels ;
- en pause, seule la composition est réencodée afin de conserver les vues de
  diagnostic et les réglages de rendu interactifs.

## Portabilité des formats

Les layouts sont explicites :

- `r32float` est lié avec `sampleType: 'unfilterable-float'` ;
- `rgba16float` est lié comme texture flottante ;
- toutes les interpolations sont réalisées avec `textureLoad()` ;
- aucun sampler filtrant ni atomic flottant n’est requis ;
- le kernel le plus chargé utilise sept textures échantillonnées et trois
  storage textures, ce qui motive les limites demandées au device.
