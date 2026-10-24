# Scènes décorées — C11 / finition C13

Le catalogue « Scènes » du studio ouvre `next.html?scene=piece` ou
`next.html?scene=bougie`. L'alias `next.html` redirige vers l'entrée par défaut
(`./`) par un module externe compatible avec la CSP Electron, en conservant
query et fragment C6. Les liens recréent proprement le studio ; un changement
de qualité reconstruit le masque dans le même cœur. Le document C6 reste v1,
sans champ d'asset ni identifiant de décor. Un lien C6 partagé conserve le
`?scene` existant et ses réglages/caméra si la recette correspond. Sans fragment,
un id de scène explicite prime sur l'autosave et recale la caméra du catalogue.

## Transformations des assets existants

- `piece-v2.gltf` : recette Bois, échelle uniforme **0,45**, translation
  **[-0,81 ; -0,054 ; 0,5625]**. La hauteur authored de 3,12 au dessous du plafond
  devient **1,35 m** au-dessus du sol de la recette ; le dessus est à 1,422 m,
  dans son domaine de 1,8 m. Le point authored [1,8 ; 0,12 ; -1,25] devient
  l'origine du foyer : les bûches restent dégagées du canapé et de la table,
  et le mur arrière est derrière elles. Le décor déborde du volume fluide :
  seule sa portion dans ce volume est simulée. L'asset n'a pas de cheminée ;
  `chimney.ts` et `decor.ts` l'ajoutent localement (voir ci-dessous).
- `bougie-v1.gltf` : recette Bougie, échelle **[0,11 ; 0,088 ; 0,11]**, origine
  inchangée. La cire atteint **0,0572 m**, la mèche **0,06512 m**, ce qui aligne
  le modèle sur les sources existantes à 0,0585–0,068 m. Le rapport vertical
  de 0,80 ajuste les proportions du modèle à la recette ; le rayon de cire de
  0,0253 m enveloppe son support analytique, y compris au pied légèrement
  irrégulier du modèle. L'asset ne contient pas de table :
  un plateau de **0,32 × 0,012 × 0,26 m** et quatre pieds sont ajoutés sous y=0.

Le sol studio nommé `core/floor` est masqué pendant le décor et sa visibilité
initiale est restaurée à sa sortie. Les supports analytiques et les sources des
recettes restent ceux du cœur. Les façades de coupe authored avec alpha nul
sont masquées au rendu, mais **restent dans les meshes du masque**. Le plafond
est rendu opaque, avec une ouverture pour le conduit, pour que sa face
inférieure et l'obstacle soient visibles ;
la caméra est placée sous celui-ci. Aucune lecture GPU ni construction
d'obstacles par frame.

## Cheminée visuelle — C13

Le linteau plein de C11 bloquait le centre du panache ; sa profondeur de 0,5 m
laissait aussi passer la fumée devant le foyer. Les jambages couvrent maintenant
0,9 m de profondeur. Le linteau (y=0,55–0,64 m) forme quatre parois autour d'une
ouverture de **0,76 × 0,76 m**, centrée en [0 ; y ; -0,02]. Une hotte creuse se
resserre jusqu'à y=1,02 m vers un conduit intérieur de **0,34 × 0,34 m**, centré
en [0 ; y ; -0,03]. Ses parois de 7 cm montent à **1,90 m**, au-delà de la sortie
ouverte du domaine Bois (1,8 m). Aucun bouchon horizontal n'est ajouté.

Le plafond authored est remplacé en mémoire par quatre panneaux fermés autour
de la même ouverture. Chaque panneau et chaque paroi est un mesh fermé distinct,
dans le rendu et dans le masque : fusionner les boîtes jointives ferait passer
le voxeliseur en coque non manifold. Le matériau, sa teinte et les transformations
du plafond sont conservés ; l'ancienne géométrie est libérée immédiatement.

La recette Bois et son domaine **0,9 × 1,8 × 0,9 m** suffisent aux vérifications
C13 décrites ci-dessous ; aucun agrandissement ni nouvelle recette n'est ajouté.
Le tier conserve son budget de cellules et la sortie se fait au sommet du domaine.
Il s'agit d'un guidage visuel par obstacles statiques, sans tirage calibré ni
validation de conservation. Le retour aux recettes enlève le décor et son masque.

## Propriété, annulation, validation

`session.ts` possède le GLTF, les boîtes et leurs géométries/matériaux/textures.
Le fetch reçoit un AbortSignal ; un parsing glTF tardif libère ses ressources.
Avant chaque reconstruction, le masque précédent est retiré et le Worker est
annulé. Révision, identité de grille, recette et signal sont contrôlés avant
application du résultat. Sortie, erreur, démontage et pagehide libèrent le décor.
Les ressources partagées ne sont détruites qu'une fois. Aucun nouveau device.

Depuis le lot Effect du 23 octobre 2026, `session.ts` charge
`loadDecorEffect.ts` à la demande. Son scope possède le modèle en préparation
et le libère en cas d'erreur ou d'annulation ; un commit réussi en transfère
explicitement la propriété à la session jusqu'à `clear()` ou `dispose()`.
Une acquisition non annulable est attendue avant sa libération. Le signal
externe continue d'annuler le fetch et le Worker ; les gardes de révision,
grille et recette restent indispensables avant le commit.
Les erreurs de chargement, assemblage et masque portent un tag et leur cause.
Effect ne s'exécute ni dans la boucle de frame ni dans le Worker de voxelisation.

- `npm run app:check` : tests CPU, assets réels, occupation du plafond dans les
  quatre tiers, passage libre de largeur finie depuis le foyer jusqu'au sommet,
  parois de hotte/conduit, budget ≤40 meshes et ≤512 triangles, annulation et
  réponses obsolètes, erreurs et propriété.
- `node --experimental-strip-types scripts/test-app-scenes.mjs --browser` :
  vérification WebGPU Chrome visible, serveur Portly C13 préalable sur 5213 ;
  `APP_URL` permet une autre URL du studio. Captures et rapport dans
  `artifacts/refonte/C13/`. Le banc `core.html` reste inchangé. Le test s'arrête
  à 6 puis 18 secondes simulées en M, puis à 18 secondes en S. Il relit un seul
  plan XY de suie GPU par tier, animation arrêtée, pour contrôler sa présence
  dans la hotte et dans le conduit sous/au-dessus du plafond. Ces deux lectures
  sont explicites et propres à `--browser`, sans branchement produit.

L'occupation CPU du plafond ne prouve pas à elle seule que la fumée GPU vient
y buter. Cette observation visuelle doit être consignée après lecture des
captures ; aucune mesure de performance ni validation physique n'est déduite
des tests CPU.

## Vérification native C13 du 17 octobre 2026

Chrome **155.0.8059.82**, WebGPU natif sur Mac, onglet visible, 1280 × 900,
DPR 1, serveur Portly C13 sur 5213. Captures avant/après à 6 et 18 secondes
simulées dans `artifacts/refonte/C13/` : le rectangle au-dessus du foyer n'est
plus visible dans le cadrage du catalogue. La hotte et le conduit sont opaques ;
ces images seules ne montrent donc pas le transport à l'intérieur du conduit.

Le contrôle GPU ponctuel à 18 secondes trouve de la suie dans les trois régions
intérieures : hotte (y=0,68–0,98), conduit sous plafond (1,05–1,30) et au-dessus
(1,44–1,75). Moyenne du proxy de suie au-dessus du plafond : **1,773 en M**,
**1,327 en S** ; détails des cellules et maxima dans `browser-report.json`.
Cela confirme la présence de fumée dans le conduit pour ces états capturés,
sans quantifier son débit ni garantir l'absence de toute fuite.

La campagne passe aussi M → S, le retour aux recettes/au sol analytique,
le rechargement Bougie, l'affichage à 375 × 812 et le retour à Bougie analytique.
Aucune erreur console/page ; pic d'un seul device vivant. Aucun test GPU en
L/XL, aucune mesure de performance et aucune qualification Windows/NVIDIA.
Les contrôles de passage et d'occupation L/XL restent CPU uniquement.

## Observation historique C11 du 17 octobre 2026

Chrome 155.0.8059.82, WebGPU natif, onglet visible : les deux décors ont été
chargés et capturés (`piece-M.png` après 6 s simulées, `bougie-S.png` après 3 s,
plus `bougie-mobile.png` à 375 × 812). Aucun message d'erreur console/page dans
la campagne. Un seul device vivant observé en StrictMode et lors du changement
de grille M → S. Chargement par id, retour aux recettes, restauration du sol et
rechargement de page vérifiés. Les FPS visibles sur ces images ne constituent
pas une mesure de performance.

Le plafond est présent dans le masque et visible dans le décor. Sur la capture
de la pièce, le panache reste difficile à distinguer des surfaces éclairées :
**le contact de la fumée avec le plafond n'est pas confirmé visuellement**.
La scène garde la recette Bois telle quelle ; aucun réglage du cœur n'a été
modifié pour forcer cette observation. Ce point reste à qualifier à l'œil.

Le test historique `APP_URL=http://localhost:5211/next.html npm run app:studio`
a été interrompu : ses sorties sont fixées dans le dossier partagé C9 et il
y avait déjà régénéré `shared-url.txt`, une photo et les trois captures
`studio-1280x900.png`, `studio-800x600.png`, `studio-375x812.png`. Il n'est pas
compté comme PASS C11 ; ces images C9 ne doivent plus servir de preuve de leur
ancien état. La campagne retenue est celle de `test-app-scenes.mjs --browser`,
avec ses sorties exclusivement dans C11.
