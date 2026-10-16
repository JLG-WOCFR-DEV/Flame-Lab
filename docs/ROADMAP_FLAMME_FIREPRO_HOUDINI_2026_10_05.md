# Roadmap flamme — Fire Pro et Houdini — 5 octobre 2026

**Complément du 10 octobre :** l’[éditeur Fire Pro](https://dgreenheck.github.io/threejs-fire-pro/)
est maintenant inspecté en fonctionnement et ses sources officielles sont
publiques. Voir l’[audit actuel](./AUDIT_FIRE_PRO_2026_10_10.md) et la
[roadmap consolidée](./ROADMAP_FLAME_LAB_2026_10_10.md). Les observations
ci-dessous sur la liste d’attente et les posts restent datées du 5 octobre.

Proposition pour la session suivante. Elle précise le lot **E5 — Mouvement**
de [la roadmap d’expérience](./ROADMAP_EXPERIENCE_FEUX_2026_10_02.md).
Elle ne remplace pas `docs/ROADMAP_ACTIVE.md`, ni la gate
`0.6.6-browser-scripted-rigid-motion-campaign-validation`.

Aucun solveur, preset, shader ou capture n’a été modifié pour écrire ce
document. Les chiffres d’images sont lus sur des frames publiques. Ils ne
sont pas des mesures Flame Lab et ne sont pas des valeurs à recopier.

## État d’exécution

F1 (`advected-flame-lifetime-outputs-v1`) puis F2–F5 ont été codés et testés
le 5 octobre 2026, sous Node 22.16.0 et sur WebGPU Apple/Metal local.
`validate:project` passe après correction du lancement strip-types du test
bois. Les effets restent opt-in, gains nuls ; presets et bibliothèque intacts.

F6a est un prototype de sous-boîte dans une allocation dense. Sa parité passe,
mais sa mesure de coût est défavorable : **ne pas le promouvoir ni ouvrir F6b**.
La prochaine décision concerne le coût du suivi de domaine, avec rollback dense.

Cycle, preuves CPU/GPU, observations Torche/jet et limites :
[rapport F2–F6](./EXECUTION_CHAMP_FLAMME_F2_F6_2026_10_05.md).
Contrats : [plan](./PLAN_CHATGPT_CHAMP_FLAMME_2026_10_05.md).
Répartition IA/effort et relais Grok 4.7 :
[roadmap IA](./ROADMAP_CHAMP_FLAMME_IA_EFFORT_2026_10_05.md).

## 1. Ce que Dan Greenheck montre

Sources lues le 5 octobre 2026. Compte [@dangreenheck](https://x.com/dangreenheck).
Page produit, encore en liste d’attente, sans exemples chargés :
[Three.js Fire Pro](https://threejsroadmap.com/assets/threejs-fire-pro).

La page annonce un volume temps réel WebGPU : panaches, jets, boules de feu,
sources mobiles, émission depuis des maillages, contournement d’obstacles,
vent, turbulence, refroidissement, expansion, auto-ombre, absorption,
diffusion, lumière portée, profondeur et reflets. Ce texte est une promesse
commerciale. Les posts et les images ci-dessous sont la preuve disponible.

### Champ flamme, pas seulement du carburant

Le 11 septembre 2026, Dan écrit qu’il a refait la simulation pour que le
mouvement transporte le champ flamme, au lieu de transporter le carburant.
Le rendu s’améliore. Le prix annoncé : il ne peut plus transporter du
carburant ou de l’oxygène imbrûlés, et il veut recombiner les deux pour les
lance-flammes.

[Post](https://x.com/dangreenheck/status/2098507908460007436). Sur la frame
à 24 s, l’éditeur dense affiche un domaine 4 × 8 × 4 m, 128 × 192 × 128
cellules, et un panneau « Flame evolution » : durée de vie, taux de fumée,
taux de chaleur, taux d’expansion, puis portance, poids de la fumée et
amortissement. Le modèle d’émission affiché ailleurs le même jour est
« Thermal: blackbody ».

### Les deux champs coexistent ensuite

Le 2 octobre, l’inspecteur d’un émetteur a quatre débits : Flame, Heat,
Smoke, Fuel. Le texte d’aide, lu sur l’image, sépare la jeunesse de la
flamme des apports de chaleur, de fumée et de carburant. Les presets cités
dans cette aide vont de la petite flamme au jet et au panache de fumée.
Ce ne sont pas des valeurs à installer ici.

[Post et vidéo](https://x.com/dangreenheck/status/2105896407991218561).

### Domaine qui suit la flamme

Le 30 septembre, Dan décrit une voxelisation clairsemée : on fixe la taille
de voxel, le volume grandit avec les régions actives.
[Post](https://x.com/dangreenheck/status/2105306482153840864).

La vidéo du même soir montre encore une seule boîte dorée qui se réajuste,
avec plusieurs émetteurs et des forces Vent et Turbulence applicables au
volume entier ou à des émetteurs choisis. L’aide indique que la
superposition ne cumule pas la force.
[Post](https://x.com/dangreenheck/status/2105375696897937486).
Il signale lui-même qu’un réajustement trop rapide fait stutter.

Le 2 octobre, la structure devient des blocs alloués et libérés autour de
chaque panache. La vue de debug dessine ces blocs. Deux torches éloignées
tournent autour de 240 images/s sur sa machine, avec une capacité bien
plus grande que le nombre de voxels actifs. Il attribue la piste à la façon
dont Houdini évite un volume fermé.
[Post](https://x.com/dangreenheck/status/2105896407991218561).

### Le gain de temps n’est pas une baisse de résolution

L’image du 30 septembre 06:09 compare, à **6,82 M voxels dans les deux
lignes**, 17 images/s et 59,3 ms pour environ 463 Mio, puis 240 images/s et
4,2 ms pour environ 271 Mio.
[Post](https://x.com/dangreenheck/status/2105178225760674212).
Le 4 octobre, il écrit que la plupart des approximations qu’il essaie
détruisent la finesse.
[Post](https://x.com/dangreenheck/status/2106619685684818339).
La frame d’explosion lue montre un plafond de voxels très au-dessus des
voxels actifs, un anneau au sol, puis un nuage haut encore incandescent au
centre. Le temps de frame remontre quand le nuage grandit.

### Outillage déjà visible

- Hiérarchie : simulation, émetteurs, forces. Presets nommés, dont petite
  flamme, feu de camp, lettres en feu, fumée industrielle, feu coloré,
  allumage retardé, projectiles, lance-flammes.
- Vues de champs : chaleur, vorticité, fumée, oxygène, en volume ou en
  coupe, avec plage et flèches de vitesse. La légende de vorticité dit que
  le rotationnel est reconstruit à partir des dérivées de vitesse.
  [Post du 11 septembre](https://x.com/dangreenheck/status/2098444936668500319).
- Émission depuis un maillage, lettres « FIRE », reflets au sol, sondes
  d’auto-éclairage. Le cartouche du preset High, lu sur la frame, annonce
  un cycle de pression, MacCormack, un filtre cubique et des pas d’ombre
  séparés des pas de rayon.
  [Post du 15 septembre](https://x.com/dangreenheck/status/2099952444830540191).
- Export flipbook déjà montré le 8 septembre, export OpenVDB annoncé, pas
  démontré dans les frames lues.
  [Post](https://x.com/dangreenheck/status/2097127225598374370).
- Il cite EmberGen comme référence, et le lance-flammes contre une cabane
  de JangaFX comme un niveau au-dessus.
  [Post](https://x.com/dangreenheck/status/2105311669660336444).

Ces frames ne donnent ni le GPU de Dan, ni un protocole. Ne pas les
comparer à une campagne Flame Lab.

## 2. Comment Houdini fait une flamme

Documentation SideFX lue le 5 octobre 2026.

- [Fonctionnement du solveur](https://www.sidefx.com/docs/houdini/pyro/background.html)
- [Champ flame](https://www.sidefx.com/docs/houdini/pyro/flames.html)
- [Sparse et dense](https://www.sidefx.com/docs/houdini/pyro/sparsity.html)
- [Workflow de look](https://www.sidefx.com/docs/houdini/pyro/lookdev.html)

Le pas, dans l’ordre publié, est : diffusion et refroidissement de
`temperature`, advection de `density`, `temperature`, `flame` et `vel`,
vieillissement de `flame` et génération de ses sorties, dissipation de
`density`, sourcing, redimensionnement, forces, portance, viscosité,
opérateurs de forme, forces custom, puis projection de pression.

`flame` est la durée de vie restante des réactifs. On le source de
préférence en **maximum**, pour le rafraîchir sans l’empiler. Il est
advecté. Une durée de vie `L` met `L × f` secondes à épuiser une valeur
`f`. Ses trois sorties sont indépendantes :

| Sortie | Champ touché | Rôle visuel |
| --- | --- | --- |
| Fumée | `density` | suie, plutôt quand la flamme vieillit |
| Température | `temperature` | la réaction chauffe, en addition ou en tirage vers le haut, sans refroidir le gaz |
| Expansion | `divergence` | vitesse vers l’extérieur après la projection |

La divergence positive devient, à la projection, une vitesse qui sort.
C’est le mécanisme du champignon et de la boule de feu qui continue à
gonfler. Une divergence négative aspire. La projection sans divergence
reste incompressible.

La portance vient de `temperature`, entre une température ambiante et une
température de référence. Le refroidissement ramène `temperature` vers
l’ambiante. La dissipation réduit `density`. En sparse, un seuil
« clamp below » empêche des miettes de densité de garder des tuiles
actives.

Les opérateurs de forme arrivent après le mouvement de masse :

- **Disturbance** : accélérations aléatoires, pour casser une calotte trop lisse.
- **Shredding** : fait tourner la vitesse selon le gradient, sans accélérer
  le fluide. Sans lui, le feu reste des langues verticales et des blobs.
- **Turbulence** : bruit de grande échelle.
- Le champ de contrôle masque chaque opérateur. Pour le feu, ce masque est
  souvent `flame` ou `temperature`.

Le mode sparse suit les champs de référence, par défaut `density` et
`flame`. Le conteneur s’ajuste, puis la région active est un ensemble de
tuiles 16³, dilaté par un padding. L’inactif est du vide : deux panaches
ne se voient pas tant que leurs régions ne se rejoignent pas. Un padding
trop faible donne des marches. Un sous-pas trop faible sur une source
rapide donne des traînées. Le filtrage hourglass traite des traînées minces
alignées sur les axes.

Le rendu recommandé sépare le champ d’émission (`flame`) et le champ de
couleur (`temperature`, corps noir). Une plage d’émission étroite donne un
bord de flamme net.

Avant Houdini 18, le modèle était `fuel` qui brûle en `burn`, puis `heat`.
Le modèle actuel demande que le `burn` instantané soit préparé à la source.
La propagation sur une surface est un autre nœud, Pyro Source Spread, pas
une conséquence automatique du volume.

## 3. Ce que Flame Lab a déjà

Relevé sur l’arbre du 5 octobre 2026, sans exécution GPU.

Le colorant volumique est un `RGBA` :

| Canal | Rôle actuel | Conséquence |
| --- | --- | --- |
| R | densité, dissipée par `smokeLifespan` | la suie a déjà une durée |
| G | température, refroidie par `fireLifespan` | la chaleur et la couleur de flamme meurent ensemble |
| B | `age`, horloge au texel le plus proche, `+ dt`, remise à zéro si la densité est faible | ce n’est pas un scalaire advecté ; MacCormack ne le corrige pas |
| A | carburant, advecté avec un biais vers le bas, réaction visuelle au-dessus des seuils partagés avec l’oracle CPU | proche de l’ancien `fuel → burn`, utile au film et au jet |

La réaction visuelle consomme du carburant, ajoute chaleur et suie, et
ramène `age` vers zéro. L’arrêt d’émission n’est pas une extinction
physique. Cette phrase reste vraie après F1.

La portance est `température × buoyancy − densité × poids`, avec le maintien
`jet-buoyancy-hold` entre 2 et 10 sur la vitesse horizontale. Le jet tenu
injecte température, densité et vitesse dans un cône, et peint le
champignon au point d’impact. Il ne sort pas d’une divergence de combustion.

La turbulence curl existe. Le confinement de vorticité Fedkiw existe et
reste à zéro par défaut. Il aiguise une vorticité déjà là. Il ne remplace
pas un shredding.

La projection existe (`volume/project`). Elle n’a pas de divergence cible
alimentée par une flamme.

Le rendu a déjà une rampe, un corps noir optionnel, l’épaule de langue
froide, la transmittance, des vues fuel, densité, température, age,
vitesse, pression et divergence. L’épaule compense, dans le shader,
l’absence d’un champ d’émission distinct de la température.

Les budgets Économe restent 40 pas de rayon et une échelle 0,42. Les stries
de Torche et de Brasier restent visibles à 128 et à 256 pas. Ce constat
ferme une hausse de pas comme réponse. Le grain Safe est attendu.

Le domaine interactif est dense et fixé par la scène. La voie clairsemée
est déjà classée E15, après les scènes et après une décision d’architecture.

## 4. Écart utile, dans l’ordre

1. **Émission et chaleur sont le même canal.** Houdini et le Fire Pro du
   11 septembre éclairent avec la durée de vie restante, et colorent avec
   la température. Ici, refroidir la langue éteint sa lumière. L’épaule de
   shader est un pansement.
2. **Pas d’expansion.** Le champignon du lance-flammes est prescrit dans
   le cône. Une boule de feu ne peut pas continuer à gonfler après la
   source.
3. **Pas de déchiquetage.** La turbulence et le confinement ne font pas
   tourner la vitesse le long du gradient. Les colonnes restent des blobs,
   ce que la revue du 1er octobre voit sur Panache et sur la fumée.
4. **Le domaine fixe coûte des cellules vides**, mais la grille Économe
   est déjà petite. Le sparse de Dan sert une scène ouverte à plusieurs
   millions de voxels. Le copier maintenant ne répare pas la forme.
5. **Les forces sont globales.** Fire Pro attache vent et turbulence à
   un émetteur, sans cumuler les chevauchements. Utile après la forme.
6. **La lumière de la flamme est un point par émetteur.** Fire Pro montre
   des sondes internes, des pas d’ombre et un reflet au sol. Déjà partiel
   ici via le film de sol et les points. À traiter après la forme.
7. **L’émission de maillage** existe en repli de surface dans la roadmap
   d’expérience. Les lettres en feu sont une démo, pas le prochain lot.

## 5. Lots

Chaque lot est une intention. Rollback nommé avant le code GPU. Oracle CPU
dans le même changement que la formule. `npm run validate:project` avant
et après, sous Node 22.16.0. Ne pas mélanger deux lots. Ne pas recapturer
la bibliothèque tant que le lot ne change pas un preset publié.

### F1 — Oracle du champ flamme

Durée de vie restante, transportée par la vitesse, source en maximum,
épuisée par une durée `L`. Trois sorties pures, testées sans GPU :

- fumée ajoutée à la densité, plus forte quand la valeur restante baisse ;
- chaleur en tirage vers le haut, qui ne refroidit pas une cellule déjà
  plus chaude ;
- expansion écrite comme une divergence cible, pas comme une vitesse.

`dye.b` n’est pas réutilisé dans ce lot. L’horloge `age`, le biais du
carburant et `fireLifespan` restent. `fireLifespan` continue de refroidir
la température. Ce n’est pas la durée de vie de la flamme.

Fichiers neufs, sans branche dans `VolumeFireEngine` : un module sous
`src/volume/` et un test de comportement. Cas minimum : une source à 1
s’épuise en `L` secondes ; une source répétée en maximum ne dépasse pas 1 ;
la sortie chaleur ne baisse pas une température plus haute ; la sortie
fumée est nulle sans flamme ; l’expansion est nulle à flamme nulle et
positive dans la plage choisie ; toutes les sorties sont finies.

Rollback : ne pas appeler le module. Aucun schéma, aucun preset.

Interdit : oxygène, pyrolyse, claim d’extinction, changement des seuils
0,001 et 0,02 du carburant actuel, changement du maintien de portance.

### F2 — Brancher la flamme, sorties à zéro par défaut

Une texture scalaire dédiée, ou un emplacement versionné dont le rollback
restaure l’horloge `age` si l’on décide plus tard de recycler `dye.b`.
Le défaut de F2 est une allocation séparée, pour ne pas casser la vue
`age` ni le gauchissement qui lit `dye.b`.

Le pass advecte ce scalaire avec la même vitesse que la densité. La source
des émetteurs existants écrit en maximum une valeur dérivée de l’injection
de température déjà calculée. Les trois gains de sortie sont des uniformes
à zéro. À zéro, les champs densité, température et vitesse restent ceux
d’aujourd’hui.

Le rendu peut, derrière un uniforme séparé et à zéro par défaut, prendre
l’émission dans ce scalaire et la couleur dans la température. L’épaule
`cool-tongue-shoulder-v1` reste le chemin par défaut.

Preuve : test CPU de la formule d’advection et d’épuisement ; le check
volume épingle les gains à zéro et le nom du pass ; pas de campagne GPU
dans le lot. Une observation locale ultérieure, hors de ce lot, comparera
une Torche aux gains nuls puis à des gains faibles, même caméra, même seed,
sans hausser les 40 pas.

Rollback : gains à zéro et pass non dispatché. Libérer la texture dans le
même `dispose` que les autres champs.

### F3 — Déchiquetage

Après l’advection de vitesse, avant la projection. La vitesse est tournée
autour de l’axe du gradient de flamme, ou de température si F2 est absent.
La norme de la vitesse est conservée. Le masque est la flamme. La force
zéro ne dispatch pas.

Ce n’est pas `vorticityConfinement`. Ne pas monter cette valeur pour
imiter l’effet.

Preuve CPU : un cisaillement vertical devient oblique, la norme est
conservée à une tolérance fixée, le masque nul laisse la vitesse identique,
le résultat est fini. Le check volume épingle la force par défaut à zéro.

Rollback : force à zéro.

### F4 — Expansion dans la projection existante

La divergence cible de F1 entre dans `volume/project` comme objectif, pas
comme un deuxième solveur. Le jet tenu conserve son cône et son maintien
de portance. Le champignon peint reste en place tant qu’une observation
n’a pas montré un gonflement émergent comparable. Ne pas retirer le cône
dans ce lot.

Houdini désactive l’advection-reflection quand la divergence est active.
Ici, MacCormack reste opt-in et expérimental. F4 ne l’active pas.

Preuve CPU : une divergence positive au centre produit, sur un champ de
vitesse nul, une composante sortante après une projection miroir déjà
existante, ou un nouveau miroir minimal si aucun n’accepte un objectif.
Documenter lequel. Pas de nouveau budget Jacobi.

Rollback : divergence cible forcée à zéro avant la projection.

### F5 — Vues d’atelier, sans lecture GPU

Étendre les vues déjà branchées dans `volumeRenderOps` : flamme, et
magnitude du rotationnel calculée dans le shader depuis la texture de
vitesse. Aucun readback dans la boucle. La plage est un uniforme.

Rollback : retomber sur la vue densité.

### F6 — Domaine qui suit, seulement après F2 et F4

Ne pas l’ouvrir tant que la forme dense n’a pas changé sur une Torche et
un jet. Deux marches, dans cet ordre, chacune réversible vers la grille
fixe :

1. Sous-boîte dense dans l’allocation actuelle, recalée sur densité et
   flamme, avec hystérésis d’au moins une marge de cellules. C’est le
   réajustement du 30 septembre, pas encore les tuiles.
2. Tuiles actives, seulement si la sous-boîte montre que le coût vient
   des cellules vides. Padding explicite. L’inactif est du vide, à
   documenter. Pas de revoxelisation de collision par frame. Le champ
   solide reste celui de la tranche rigide.

Le stutter noté par Dan est un critère d’arrêt : si le recalage saute plus
d’une fois par dixième de seconde simulée, augmenter l’hystérésis au lieu
de réduire le pas.

Ce lot ne change pas la grille Économe 64 × 64 × 128 ni les budgets de
rendu. Il ne prétend pas aux 240 images/s de Dan.

### Plus tard, hors de cette feuille

- Forces par émetteur, sans cumul en cas de chevauchement.
- Sondes de lumière et pas d’ombre, en plus des points d’émetteur.
- Lettres ou maillage comme source rasterisée une fois par changement
  structurel, pas par frame.
- Export OpenVDB. Le flipbook existe déjà.
- Feu coloré : la rampe existe. Un preset stylisé attend une décision
  artistique, pas un solveur.
- E14, fuel et oxygène réactifs, reste la voie recherche. F1 ne l’ouvre pas.
  Le carburant du canal A suffit pour le film et le jet.

## 6. Interdits pour la session qui exécute F1

- Ne pas modifier `VolumeFireEngine`, les presets, les recettes, les
  shaders, le schéma de scène ni les médias publiés.
- Ne pas hausser les pas de rayon, l’échelle de rendu, ni la grille pour
  obtenir un GO visuel.
- Ne pas présenter F1 comme une combustion, une extinction ou une parité
  EmberGen, Houdini ou Fire Pro.
- Ne pas lancer la campagne Windows, ni une matrice 8×2.
- Ne pas recycler une capture ou un hash de build.

## 7. Critère pour passer de F1 à F2

F1 est prêt quand le test de comportement couvre les six cas de la section
F1, que `validate:project` passe, et que le module n’est importé par aucun
pass GPU. F2 s’arrête si le gain nul ne reproduit pas les champs actuels
sur l’oracle. On ne passe pas à F3 pour compenser un F2 instable.
