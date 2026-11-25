# Bilan de Flame Lab et pistes tirées d'EmberGen, au 25 novembre 2026

Base lue : `26fa151`, branche `codex/brasero-palette-3d` (trois commits C74
au-dessus de `refonte/p0-socle` `dc6339b`), version `0.7.0-alpha.1`. Ce
document est un diagnostic et une proposition de lots. Il ne change aucun
code, aucune référence et aucune mesure.

**Le socle technique est sain et bien tenu, mais l'image n'a pas progressé
depuis la mi-octobre : la fumée n'est pas éclairée par le feu, le panache
s'arrête net sur la boîte de simulation et les flammes manquent de détail fin.
Ce sont exactement les trois points où EmberGen est fort. Les six lots proposés
plus bas visent d'abord l'image, puis l'usage (réglages simples, export).**

## Ce qui a été vérifié aujourd'hui

- `npm run validate:project` sur `26fa151` : **code 0** (typage, cœur, Rust,
  studio, audio, bureau simulé, fermeture, documentation, notices, manifeste).
  Ce sont des contrôles CPU. Aucun navigateur, aucun GPU, aucun Electron n'a
  été lancé pour ce bilan.
- Images regardées : références du 10 novembre (`artifacts/refonte/C72/recipes-1`,
  Bois à 12 s, Brasier à 20 s, grille M, 1280 × 900) et captures du brasero du
  17 novembre (`output/playwright/C74-quality`). Le jugement sur l'image repose
  sur ces captures, pas sur une séance en direct.
- `npm view three version` rend `0.187.0` : la r188 attendue pour reprendre
  C65 n'est pas publiée sur npm à l'heure de ce bilan.
- EmberGen : documentation des nœuds, feuille de route et page produit de
  JangaFX, lues le 25 novembre 2026 (liens en fin de document). Les notes de
  version 1.0 à 1.2 n'étaient pas accessibles. Les éléments annoncés pour la
  version 2 sont des annonces, pas des fonctions essayées.

## Ce qui est solide

- **Un cœur compact et lisible.** 13 400 lignes de TypeScript pour le cœur, le
  studio et les bancs, hors flamme 2D restaurée. Le solveur fait une advection semi-lagrangienne d'ordre 2 avec
  correction MacCormack bornée, une projection multigrille à départ chaud et
  une combustion réduite à quatre grandeurs par cellule (combustible, chaleur,
  suie, réaction).
- **Chaque noyau GPU a son miroir CPU testé** (`combustion.ts`, `multigrid.ts`,
  `flameShading.ts`), et les images de recette sont reproductibles au bit près
  depuis C72. C'est rare, et c'est ce qui permet de modifier le rendu sans
  avancer à l'aveugle.
- **Des choses qu'EmberGen ne montre pas dans sa documentation** : du bois qui
  se consume et s'effondre (C52, C53), des outils tenus à la souris (eau,
  souffle, étincelle, explosion), des sorts, une vue subjective, le son, le
  partage par lien, le tout dans un navigateur.
- **Une discipline de preuve** : journaux par lot, distinction entre tests CPU,
  navigateur et Electron, refus d'inventer une mesure.

## Ce qui pèse

1. **L'image n'est plus jugée.** Le dernier accord visuel date du 19 octobre
   (C23, C25). Depuis, C27, C52, C53, C62, C63, C66, C67 et C68 portent tous
   la mention « look non jugé ». Seul le brasero de C74 a reçu un retour, le
   17 novembre : « ça fonctionne bien », avec un compromis à trouver entre
   réalisme et fluidité. Les fonctions s'empilent sur un rendu qui n'a pas été
   regardé.
2. **Trois défauts visibles sur les captures.**
   - La fumée reste gris sombre juste au-dessus des flammes. Le rayon ne reçoit
     que la lumière clé et l'ambiante
     ([FlameVolumeRenderer.ts:414](../../src/core/render/FlameVolumeRenderer.ts)) ;
     le feu n'éclaire que le décor, par une lumière ponctuelle estimée sur CPU.
   - Le panache dessine la boîte : sommet coupé à plat pour le Bois, silhouette
     rectangulaire pour le Brasier. Les éponges de bord de C48 existent mais
     aucune recette ne les active, et le rendu n'a pas de fondu de bord.
   - Les flammes sont molles. En grille M une cellule fait 14 mm pour le Bois
     et 25 mm pour le Brasier ; par défaut le rendu est à 0,75 et le filtre
     temporel à 0,8.
     Le seul détail fin est un bruit qui déplace les lectures.
3. **Le portage Rust/wasm consomme sans aboutir.** Près de vingt lots (C38 à
   C61) et 11 500 lignes de Rust et WGSL. La porte de bascule reste en échec à
   5 sur 6 (Brasier 1,04 pour un seuil de 1,03), alors qu'un même arbre varie
   de 0,075 d'une campagne à l'autre : le seuil est plus fin que le bruit de la
   machine. Toutes les nouveautés depuis C52 sont en TSL seul, et chaque
   retouche de `FlameSolver.ts` ou de `presets.ts` oblige à régénérer des
   empreintes Rust.
4. **Les mesures de fluidité sont anciennes.** Les chiffres du studio datent
   d'avant C46. Le brasero a donné 17 ms d'intervalle médian le 16 novembre,
   puis 34, 50 et 67 ms selon le profil le lendemain, machine chargée. On ne
   sait pas aujourd'hui à quelle cadence tourne le studio.
5. **Le projet s'éparpille.** Dix recettes, quatre entrées (`index.html`,
   `core.html`, `flamme2d.html`, `palette.html`), le festival, les sorts, le
   couloir, l'arène, la cabane. Quatre briefs attendent (C64, C69, C70, C71) et
   C65 attend la r188.
6. **L'outillage est lourd.** 108 scripts npm, 152 fichiers de scripts
   (18 300 lignes, plus que le produit), 76 worktrees et 81 branches locales.
   `main` a 414 commits de retard sur la branche courante.
7. **L'état central est en retard sur les lots.** `project-status.json` date
   sa génération du 28 octobre et garde « variantes d'image sous Chrome 156 :
   ouvert, inexpliqué », alors que C72 en a trouvé et corrigé la cause.
   `START_HERE.md` désigne encore le bilan du 28 octobre comme état courant.

## Flame Lab face à EmberGen

| Sujet | EmberGen | Flame Lab | Lecture |
| --- | --- | --- | --- |
| Grille | Dense en 1.x, avec suréchantillonnage ×2 à ×4 ; grille creuse annoncée pour la 2 (200 millions de voxels actifs sur 6 Gio) | Dense, de 48 × 96 × 48 à 128 × 256 × 128 | Écart attendu pour un navigateur ; à ne pas poursuivre |
| Advection | Linéaire ou cubique, ordre de remontée réglable | Ordre 2, MacCormack borné sur les scalaires | Même niveau |
| Pression | Multigrille et sur-relaxation, itérations réglables | Cycle en V, un ou deux cycles, départ chaud | Même niveau |
| Tourbillons | Intensité, grande échelle, masques par température, fumée et vitesse | Confinement, renfort dans la flamme, bande de chaleur (C48), turbulence | Même niveau |
| Combustion | Seize réglages environ, que JangaFX juge lui-même confus et veut refaire | Treize réglages, porte d'allumage lisse, miroir CPU | Modèle plus lisible ici, mais exposé par 40 curseurs |
| Émetteurs | Treize primitives, maillages FBX et Alembic animés, rafales, pression aléatoire | Trois formes, huit brosses au plus, quatre genres | Écart, sensible sur les grandes sources |
| Forces | Ligne, tore, bruit, point, champ de vecteurs, tourbillons | Brosse de force, vent constant, turbulence | Écart modéré |
| Particules | Émetteur de particules portées par le fluide | Aucune | **Écart net** : pas de braises |
| Lumière dans la fumée | Ombres, occlusion ambiante, contribution des flammes, phase à plusieurs octaves, lumières ponctuelles et spots | Une lumière clé, une ambiante, ombre volumique en demi-résolution | **Écart le plus visible** |
| Couleur des flammes | Corps noir, rampe de couleur ou dégradé libre | Corps noir et zone bleue | Écart, utile aux sorts |
| Netteté | Accentuation sous-voxel au lancer de rayons | Bruit de détail seulement | **Écart net** |
| Bords du domaine | Masque de forme avec intensité et distance | Coupe franche sur la boîte | **Écart net** |
| Animation | Images clés, courbes, modulateurs, boucles avec fondu | Partition du festival, sorts ; pas de courbe sur un réglage | Écart, peu gênant aujourd'hui |
| Export | Planches d'images, séquences EXR, PNG, TGA, seize passes, VDB | Une photo PNG et un lien de partage | **Écart net** : rien ne sort du studio |
| Interface | Graphe de nœuds, plus de cent projets types | Boutons, dix recettes, tiroir expert | Différence voulue |
| Jeu en direct | Édition de paramètres | Outils tenus, sorts, vue subjective, son | Avance de Flame Lab |

## Ce qu'il faut prendre d'EmberGen

Six lots, dans l'ordre conseillé. Les trois premiers changent l'image et
demandent chacun un jugement sur captures avant le suivant. Les numéros suivent
C74. Sauf décision contraire sur le portage (voir plus bas), ils sont écrits
pour le moteur TSL.

### C75 — La fumée éclairée par le feu, les bords fondus

- **Chez EmberGen** : « Flames contribution », « Scattering radius »,
  « Scattering occlusion » ; pour les bords, « Mask shape », « Mask
  intensity », « Mask distance ».
- **Proposition** : calculer une lueur de feu en basse résolution, à côté de
  l'ombre de la lumière clé, et l'ajouter à la diffusion de la fumée. Le volume
  de lumière est une texture à quatre canaux dont un seul sert aujourd'hui.
  Activer l'éponge haute et ajouter un fondu de rendu sur les dernières
  cellules des faces ouvertes.
- **Preuve** : miroir CPU dans `flameShading.ts`, tests de rendu, temps GPU par
  passe avant et après, nouvelles références d'images, paires avant/après
  soumises au jugement.
- **Risque** : toutes les références d'images changent, par intention.

### C76 — La netteté sous-voxel

- **Chez EmberGen** : « Raymarch sharpening », accentuation au rendu, sans
  toucher à la simulation.
- **Proposition** : accentuer chaleur et suie à la lecture par écart avec une
  copie basse résolution, borné pour ne jamais créer de valeur négative.
  Revoir ensuite le poids du filtre temporel, qui adoucit autant qu'il
  stabilise.
- **Preuve** : mêmes éléments que C75, plus un contrôle du scintillement sur
  une séquence, pas sur une image.

### C77 — Les braises

- **Chez EmberGen** : émetteur de particules avec un réglage « Volume » de 0 %
  (balistique) à 100 % (suit le fluide), durée de vie, condition d'émission.
- **Proposition** : quelques milliers de particules dans deux petites textures
  de stockage, avancées par une passe de calcul qui lit le champ de vitesse,
  nées dans les zones de réaction près du bois, dessinées en points additifs
  colorés par le corps noir selon leur âge. Aucune lecture GPU vers CPU.
- **Preuve** : miroir CPU de l'intégration, test de non-fuite à la destruction,
  coût GPU mesuré, jugement sur le Bois et la Cabane. Ce lot fournit les
  braises prévues par le brief C70.

### C78 — Cinq réglages simples

- **Chez EmberGen** : la feuille de route reconnaît que les réglages de
  combustion sont « convoluted and difficult to get right » et promet un
  contrôle direct de la vitesse et de la taille du feu.
- **Proposition** : cinq curseurs en tête du panneau (taille, nervosité,
  fumée, couleur, vent), chacun pilotant plusieurs des 40 réglages actuels,
  qui restent dans le tiroir expert. Aucun noyau touché, format de scène
  inchangé.
- **Preuve** : tests de `parameters.ts`, contrôles navigateur du studio,
  accessibilité.

### C79 — La planche d'images en boucle

- **Chez EmberGen** : mode « Flipbook » (taille, colonnes, lignes), alpha
  prémultiplié, bouclage par fondu entre deux intervalles.
- **Proposition** : un bouton « Planche » qui met le studio en pause, avance la
  simulation à pas fixes, rend chaque image sur fond transparent, assemble une
  grille PNG et propose le fondu de boucle. Hors de la boucle d'image, donc
  sans entorse à la règle sur les lectures GPU.
- **Preuve** : test CPU de l'assemblage et du fondu, contrôle navigateur d'une
  planche de 8 × 8, vérification de l'alpha.

### C80 — Des sources moins géométriques

- **Chez EmberGen** : « Emission gradient », pression aléatoire sur les
  émetteurs, treize primitives.
- **Proposition** : moduler le bord des brosses par le bruit et ajouter un
  gradient d'émission du centre vers le bord, pour que la base du Brasier ne
  soit plus une ligne droite. C'est un changement du noyau de réaction, avec
  son miroir CPU.
- **Preuve** : tests de `emitters.ts` et `test-core-sim.mjs`, références
  refaites pour les recettes touchées.

## Ce qu'il ne faut pas prendre

- **Le graphe de nœuds.** Il va à l'opposé du retour du 11 novembre : des
  boutons simples, pas de panneaux bavards.
- **La grille creuse et le milliard de voxels.** Hors de portée d'un onglet, et
  le saut d'espace vide du rendu couvre déjà la partie utile.
- **L'export VDB, le tracé de chemins, les filtres de style.** Pas de public
  identifié pour le premier, coût sans rapport avec le gain pour les deux
  autres.

## Décisions attendues

1. **Portage Rust/wasm : le geler.** Garder le code et `?engine=wasm`, cesser
   de repasser la porte et d'exiger la parité pour les lots d'image. La porte
   actuelle ne peut pas rendre de verdict fiable et le produit n'en dépend pas.
2. **Regarder avant d'ajouter.** Une séance de jugement sur la Cabane, le
   festival, le couloir, les sorts et le brasero, pour savoir quoi garder,
   retoucher ou retirer.
3. **Ordre des lots.** C75, puis C76, puis C77 : c'est là que l'écart avec
   EmberGen se voit le plus. C78 et C79 peuvent passer devant si l'usage compte
   plus que l'image.
4. **Rangement.** Fusionner ou non C74 dans `refonte/p0-socle`, rattraper
   `main`, supprimer les worktrees des lots fusionnés, mettre
   `project-status.json` et `START_HERE.md` à jour.

## Limites de ce bilan

Aucune séance en direct, aucune mesure GPU, aucun essai d'EmberGen. Les
comparaisons d'image s'appuient sur des captures de novembre et sur la
documentation de JangaFX. Les coûts des lots sont à mesurer dans chaque lot,
onglet visible et machine calme.

Sources EmberGen : [documentation des nœuds](https://docs.jangafx.com/embergen/pages/references/node_list.html),
[passes de rendu](https://docs.jangafx.com/embergen/pages/references/How-To%20Guides/render_passes_mapping.html),
[export VDB](https://docs.jangafx.com/embergen/pages/references/How-To%20Guides/exportVDB.html),
[feuille de route](https://www.jangafx.com/roadmap),
[page produit](https://jangafx.com/software/embergen).
