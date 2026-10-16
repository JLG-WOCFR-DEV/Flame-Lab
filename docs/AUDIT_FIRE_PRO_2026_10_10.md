# Fire Pro et les prochaines améliorations de Flame Lab

Actualisation : [bilan et visite du 11 octobre](./BILAN_FIREPRO_HOUDINI_2026_10_11.md),
avec six captures nouvelles et configuration du lance-flammes reçue ;
[roadmap de reprise](./ROADMAP_REPRISE_2026_10_11.md). Les observations et
preuves du 10 octobre ci-dessous conservent leur date. Le checkpoint de bake
préserve depuis la flamme dans le même moteur/device, sans rendre le bundle
un checkpoint portable complet.


Inspection du **10 octobre 2026** :
[application en ligne](https://dgreenheck.github.io/threejs-fire-pro/),
[dépôt officiel](https://github.com/dgreenheck/threejs-fire-pro).

## Conclusion

Fire Pro devient une référence prioritaire pour le rendu, la fluidité et les
possibilités de création de Flame Lab. L’application actuelle est utilisable,
avec un éditeur et des sources publiques. Les observations commerciales et
sociales du 5 octobre restent historiques ; elles ne décrivent plus à elles
seules ce qui est accessible.

Le résultat visible vient d’un ensemble cohérent : durée de vie de flamme,
transport, émission/absorption, reconstruction du volume, éclairage du décor
et budgets de calcul distincts. La première action proposée est de tester ces
leviers séparément dans notre rendu et nos recettes, avec comparaison à champs
figés. Le sparse complet reste une étude d’architecture conditionnelle.

## Périmètre et preuves

L’inspection utilise le navigateur intégré Codex, à 1280 × 720 pixels.
Quatre presets ont été exécutés : Campfire, Smoke stack, Flamethrower et Fire
tornado. Les réglages de rendu/qualité, le profiler GPU, le menu d’ajout et
l’export ont été inspectés. Le JSON du vortex a été téléchargé puis parsé :
format `fire-pro`, version 11, trois émetteurs et deux forces.

Les sources officielles ont été lues au commit
`c284f0b13ed2234752087b8dce24f0cb38854147`. Ce commit n’est pas une attestation
du build servi par GitHub Pages. La licence déclarée est MIT, avec notices
tierces séparées. Aucun code, shader ou modèle Fire Pro n’a été intégré au
runtime Flame Lab. Une adaptation future devra conserver sa provenance.
[Licence au commit inspecté](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/LICENSE).

Les captures originales acceptées sont conservées ci-dessous et dans
`output/research/fire-pro-2026-10-10/`, avec empreintes et métadonnées dans
`evidence.json`. Une capture de l’export Full app avait le pied de dialogue
partiellement coupé ; elle n’est pas retenue comme preuve du parcours complet.
Le format JSON fournit la capture d’export acceptée.

## Parcours observé

### 1 Simulation vide

**État : fonctionnel.** L’utilisateur voit un bouton d’ajout au centre et une
bibliothèque de presets à gauche. Les outils avancés restent sur les côtés.
L’action initiale est claire, mais beaucoup d’icônes demandent leurs libellés
ou infobulles pour être comprises.

![État vide Fire Pro](images/fire-pro-2026-10-10/01-empty.jpg)

### 2 Feu de camp

**État : fonctionnel.** Un clic charge la scène, son cadrage, ses sources et
ses forces. Le feu éclaire le sol et les bûches ; le contexte matériel rend
l’effet immédiatement convaincant. Certaines langues restent douces à cette
échelle : la capture ne démontre pas une finesse uniforme dans tous les cas.

![Feu de camp Fire Pro](images/fire-pro-2026-10-10/02-campfire.jpg)

### 3 Contrôles du rendu

**État : fonctionnel.** Flamme et fumée ont leurs groupes de réglages :
luminosité, opacité, palette thermique, lueur des suies, densité, diffusion
et auto-ombre. Cette séparation permet de régler le look sans chercher
systématiquement une autre simulation. Les unités affichées pour la couleur
ne certifient pas la température physique du gaz.

![Réglages de rendu Fire Pro](images/fire-pro-2026-10-10/03-campfire-rendering.jpg)

### 4 Qualité

**État : fonctionnel.** L’inspecteur distingue qualité de simulation et qualité
de rendu. Le preset Campfire emploie des voxels fins de 0,05 m, des briques de
16 cellules, vitesse/fumée à demi-résolution, filtre quadratique et 128 pas de
rayon. L’arbre d’accessibilité et la recette indiquent aussi lumière au quart
de résolution et rendu à demi-résolution ; ces deux contrôles sont sous le
pli de cette capture. Ces valeurs appartiennent à sa recette et à son moteur.

![Réglages de qualité Fire Pro](images/fire-pro-2026-10-10/04-campfire-quality.jpg)

### 5 Fumée

**État : fonctionnel.** Smoke stack ouvre automatiquement un décor éclairé.
Le panache rouge est visible sur le fond clair ; une commande dédiée coupe
la source. La fumée est un effet autonome, avec sa propre recette de qualité.
La palette rouge est un choix visuel.

![Panache Fire Pro](images/fire-pro-2026-10-10/05-smoke-stack.jpg)

### 6 Jet mobile

**État : fonctionnel.** Flamethrower présente une buse qui balaie la scène,
une source directionnelle, de la turbulence et une commande d’émission.
L’animation de la source participe à la scène d’exemple, au-delà d’un preset
de coefficients. Collisions détaillées et vitesse relative des parois
n’ont pas été qualifiées dans cet audit.

![Lance-flammes Fire Pro](images/fire-pro-2026-10-10/06-flamethrower.jpg)

### 7 Vortex et profiler

**État : fonctionnel, coût variable.** Fire tornado associe trois sources à
un vortex et de la turbulence. Le profiler distingue allocation, transport,
forces, pression, lumière et rendu, avec dispersion des mesures. Ouvert, il
occupe une grande partie du viewport à cette taille. Fermé puis mis en pause,
le volume retrouve une silhouette lisible.

![Profiler Fire Pro](images/fire-pro-2026-10-10/07-tornado-profiler.jpg)

![Vortex Fire Pro en pause](images/fire-pro-2026-10-10/08-tornado-paused.jpg)

Le HUD affiche parfois 60 FPS, mais aussi des valeurs sensiblement plus basses
pendant cette exploration. Le screenshot en pause mesure des frames rendues,
sans pas de simulation. Des tâches locales concurrentes, le profilage et les
captures étaient présents. Aucun p95 comparable à Flame Lab ni vitesse de
simulation par seconde réelle n’a été mesuré.

### 8 Objets et forces

**État : menu fonctionnel.** L’ajout expose émetteur, vent, turbulence,
vortex, force radiale et collider. Une hiérarchie nommée relie chaque élément
à son rôle. Ces outils ouvrent des familles d’effets différentes ; ajouter
chaque type et tester tous ses cas n’était pas le périmètre de cette visite.

![Menu des objets Fire Pro](images/fire-pro-2026-10-10/09-add-object.jpg)

### 9 Export

**État : JSON reçu et parsé.** Le dialogue propose application complète,
module JavaScript et configuration JSON. La configuration conserve scène,
caméra, sources, forces et réglages. Le fichier reçu correspond bien au
vortex inspecté. Son réimport runtime et l’exécution du ZIP n’ont pas été
testés. La source officielle confirme que le ZIP contient runtime et assets.
[Implémentation de l’export](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/editor/serialization.ts).

![Export JSON Fire Pro](images/fire-pro-2026-10-10/11-export-json.jpg)

## Ce que les sources expliquent

### Rendu

L’émission combine chaleur normalisée, durée de vie et absorption. Le glow
de flamme diminue dans sa fin de vie ; chaleur et couleur passent par une
réponse saturante et une LUT de corps noir. La même absorption participe à
l’émission et à l’atténuation, pour limiter l’aspect purement additif des
volumes épais. Les couleurs saturées restent artistiques.
[Shader d’émission](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/shaders/fire-emission.wgsl).

Le raymarch termine sur la profondeur opaque de la scène, saute des zones
vides et s’arrête lorsque la transmission est faible. Le jitter décale les
échantillons à l’intérieur de leurs intervalles sans déplacer les bornes
d’intégration. Ce sont des pistes pour les silhouettes fines et le coût,
sans augmenter systématiquement le nombre de pas.
[Raymarch](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/shaders/volume-march.wgsl).

La reconstruction propose trilinear, B-spline quadratique et cubique. Les
B-splines combinent huit échantillons filtrés ; leur usage fin est limité
aux régions contenant la flamme. La fumée possède son lissage séparé.
Le compromis dépend donc du champ et de sa visibilité.
[Reconstruction](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/shaders/volume-reconstruction.wgsl).

### Fluidité

Le canvas interactif utilise un pixel ratio de 1. Le mode demi-résolution
raymarche à moitié de la largeur et de la hauteur ; il stocke huit états de
profondeur, puis reprend le dernier segment à pleine résolution pour tenir
compte de la géométrie opaque. Cela réduit le travail principal mais ajoute
des textures et des passes ; le gain total doit être mesuré.
[Runtime éditeur](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/editor/runtime.ts),
[tranches de volume](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/VolumeSlices.ts),
[composition](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/shaders/scene-volume.wgsl).

Les grilles de vitesse/pression et de fumée peuvent être plus grossières que
la flamme. La lumière incidente utilise une résolution indépendante et un
cache généralement reconstruit tous les deux pas, avec invalidation sur les
changements pertinents. Le solveur de pression est une multigrille géométrique
sur les briques, avec lissage, restriction et correction.
[Options](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/library/options.ts),
[cache de lumière](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/VolumeLighting.ts),
[pression](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/PressureSolver.ts).

L’avancement effectue au plus un pas fixe de 1/60 s par appel et comptabilise
le temps excédentaire abandonné. Sous charge, le temps simulé peut donc avancer
moins vite que le temps réel. Comparer uniquement les FPS confondrait cadence
de rendu et quantité de simulation exécutée.
[Horloge de simulation](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/library/FireSimulation.ts).

### Domaine et contraintes de transfert

Fire Pro possède un pool de briques et une topologie sparse avec voisins,
marges, allocation et retrait différé. Ce mécanisme diffère de F6a, qui
calcule une boîte dans les textures denses de Flame Lab. Un seuil d’activité
et un budget voxel peuvent supprimer du contenu ; ils ont une conséquence
numérique et visuelle, pas seulement un effet mémoire.
[Topologie](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/TileDirectory.ts),
[options de grille](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/library/options.ts).

Le solveur copie puis relit automatiquement des compteurs et drapeaux
d’activité après ses pas. L’éclairage des surfaces utilise aussi une réduction
GPU suivie d’un readback. Ce sont des métadonnées/réductions, pas un dump
volumique complet ; elles restent incompatibles avec l’interdiction actuelle
de readback GPU→CPU par frame dans Flame Lab. Le principe visuel peut être
étudié avec une architecture adaptée, sans reprendre cette politique.
[Boucle et activité](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/FluidSimulation.ts),
[lumières de scène](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/library/SceneLights.ts).

## Effet sur la roadmap

| Priorité | Lot Flame Lab | Expérience ou livrable | Critère de sortie |
| --- | --- | --- | --- |
| P1 | R1 | Recettes torche/jet/foyer avec durée de vie, chaleur, fumée et expansion isolées. | Silhouette et mouvement comparables à temps simulé fixé, coût mesuré. |
| P1 | R2a | Émission/absorption cohérentes et masque de flamme, avec fallback après restore. | Pas de disparition des champs anciens, comparaison à champs figés et budget optique contrôlé. |
| P1 | R2b | Reconstruction plus douce ciblée sur la flamme. | Détail conservé, absence de halo aux surfaces et coût par échantillon borné. |
| P1 | R2c | Rendu interactif réduit avec composition tenant compte de la profondeur. | Gain de frame entière, géométrie devant/dans/derrière le volume correcte, mémoire et resize/libération vérifiés. |
| P1 | R2d | Lumière du feu cohérente entre volume et décor ; cache à coût borné. | Réponse aux sources mobiles/coupées, absence de scintillement excessif, aucun readback par frame. |
| P1/P2 | R5a | Recettes animées et forces explicites : jet, vortex, impulsion, fumée. | Contrôles compréhensibles, temps simulé reproductible, historique et migrations pour les nouveaux paramètres. |
| P2 | R5c | Export de configuration puis intégration à une scène Three.js. | Réception, réimport et exemple de lecture vérifiés, lifecycle et assets protégés. |
| P2 conditionnel | R3/R4 | Multirésolution, pression multigrille et sparse complet étudiés séparément. | Convergence/parité, coût complet, couverture et rollback ; gate normative conservée. |

L’ordre recommandé commence par les recettes et les expériences de rendu.
Un profiler lisible et un compteur de temps abandonné doivent accompagner
la campagne comparative. Le dense reste une référence et F6a reste désactivé.
La [roadmap générale](./ROADMAP_FLAME_LAB_2026_10_10.md) détaille les dépendances.

## Limites de l’audit

Les captures et l’arbre d’accessibilité montrent des libellés utiles pour
les commandes, sliders et statistiques. Le menu peut être fermé par Escape.
Les contrôles sous le pli, les nombreuses icônes et l’encombrement du profiler
méritent une revue à petite hauteur. Navigation clavier complète, lecteur
d’écran, contraste mesuré, tactile et mobile n’ont pas été testés : aucune
conformité globale n’est déduite de cette visite.

Les animations ont été observées, sans analyse image par image ni campagne
de performance isolée. Les autres presets sont visibles dans la bibliothèque
mais n’ont pas tous été exécutés. Fuel est un contrôle de combustion simplifié ;
la présence de ce panneau ne qualifie ni chimie détaillée ni extinction
physique. Aucun résultat Flame Lab n’est remplacé par les valeurs de ce HUD.
