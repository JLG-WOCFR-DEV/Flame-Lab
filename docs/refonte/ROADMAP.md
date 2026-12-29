# Flame Lab · Feuille de route

**La seule à suivre.** Mise à jour le 29 décembre 2026 : l'utilisateur trouve l'image **trop dessin animé** et veut du
**réaliste**. Le [virage réaliste](#realisme) passe devant tout le reste. Les anciens plans
([liste en bas](#anciens-plans)) restent la référence pour le détail technique d'un lot.

**La cible.** Un feu aussi beau qu'un vrai, qu'on allume, nourrit, ravive et éteint soi-même. On doit pouvoir
le regarder trente minutes, y jouer, et en tirer une séquence qu'on a envie de montrer.
Tous les effets sont visuels.

| Étape | Promesse | Verrou de sortie |
|---|---|---|
| [**v0.8**](#v08) | Impressionner dès les premières secondes, **avec une image qui passe pour filmée** | Le [contrat de réalisme](#realisme) tenu sur les Bûches ; trois vidéos de 15 s côte à côte (Basique, Équilibré sur M4, Ultra sur RTX 4080), un essai sur un vrai téléphone, le test en échec réparé |
| [**v0.9**](#v09) | Un feu vivant, qu'on a envie d'explorer | Une prise de 60 s sans coupure : allumer, papier, pluie ou eau, bûche qui s'affaisse, braises |
| [**v1.0**](#v10) | Créer et partager | Une séquence de 10 s créée, recadrée et exportée avec le son depuis le studio : c'est la nouvelle bande-annonce |

On ne passe pas à l'étape suivante sans l'accord de l'utilisateur sur ces vidéos. Les numéros de version sont
des noms d'étape : la version du projet ne change qu'à sa demande.

## Règles

1. Un lot = une chose que l'utilisateur voit ou entend. Seule exception : la charnière C237.
2. Une remarque de l'utilisateur passe devant la suite de la liste.
3. Pas plus de trois lots d'image ou de son d'affilée sans son avis, demandé sur une comparaison **en mouvement**
   de 10 à 20 s, toujours avec les mêmes cadrages.
4. Pas de campagne de mesures sans un défaut visible à corriger ; un contrôle léger à chaque verrou.
5. L'ouverture reste immédiate : ce qui est lourd se charge après l'apparition du feu, ou pas du tout.
6. `FlameCore.ts` (2 878 lignes) ne grossit plus. Un lot qui y touche en sort un bloc cohérent.
7. **Rien de dessiné.** Tout lot d'image tient le [contrat de réalisme](#realisme).
8. Pas de nouveau script npm sans en retirer un (192 aujourd'hui), jusqu'au lanceur unique de C237.

## À juger

Une ligne par scène. Un mot suffit : à garder, ou à retoucher.

| Scène | À regarder ou à écouter | Lots |
|---|---|---|
| **Bûches** | Mode cheminée, sève, bois accéléré ; allumette ; eau et vapeur ; flammes sans trame | [C219](journal/C219.md), [C177](journal/C177.md), [C213](journal/C213.md), [C211](journal/C211.md) |
| **L'objectif** | Fond flou, grain, exposition qui suit le feu, dans toutes les scènes sauf Basique. Trop, ou pas assez ? | [C244](journal/C244.md) |
| **Tornade, Explosion** | La plaine et la carrière, retouchées ; le son | [C219](journal/C219.md), [C217](journal/C217.md), [C212](journal/C212.md) |
| **Basique** | Jugé trop dessin animé le 29 décembre : repris par [C245](#v08) | [C222](journal/C222.md), [C218](journal/C218.md) |
| **Bougie** | La fonte et sa durée | [C207](journal/C207.md), [C202](journal/C202.md) |
| **Cabane** | L'effondrement ; la difficulté du jeu | [C209](journal/C209.md), [C203](journal/C203.md) |
| **Clip** | Exporter → Clip : le viseur, le format, le son | [C232a](journal/C232a.md) |
| **Le reste** | Guide de première visite, Torche, bande-annonce | [C206](journal/C206.md), [C188](journal/C188.md), [C204](journal/C204.md) |

C214, C215, C216 (25 décembre), C220, C221 (26 décembre), C218b sur Mac M4 (28 décembre), C239, C240, C241, C242, C243, C248 et C249 (29 décembre) sont acceptés. C218 et C222 sont jugés trop dessin animé : ils seront repris. Seuls C177, C217, C219 et C244 comptent dans la règle 3 : les lots
plus anciens attendent encore un avis, mais ne bloquent plus rien.

<a id="realisme"></a>
## Le virage réaliste

**Pourquoi l'image fait dessin animé.** La flamme vient d'un calcul de fluide, mais tout ce qui l'entoure est fabriqué par
des formules : arbres à facettes, herbe en piquants, pierres lisses, écorce aux traits noirs, lune découpée, et
des aplats vectoriels en Basique. S'y ajoutent une netteté égale partout, qu'aucun objectif ne donne, et une flamme
à contours trop marqués en Ultra.

**Le contrat.** Un lot d'image n'est fini que si :

1. la matière vient du réel : scan ou photo, sous licence CC0 (Poly Haven en premier), notée dans
   `THIRD_PARTY_NOTICES.md`. Les formules ne servent plus qu'à ce que le feu change (charbon, cendre, eau, vent) et à
   casser les répétitions ;
2. la lumière a une source : le feu, puis le ciel. Rien ne luit tout seul, rien n'a de contour ;
3. l'image a un objectif : une zone nette, un fond flou, une exposition calée sur le feu, les noirs acceptés ;
4. la comparaison se fait **à côté d'une vraie photo ou d'un vrai film**, et non plus seulement avec notre ancienne image ;
5. l'ouverture reste immédiate : le feu d'abord, dans la nuit noire ; la forêt apparaît ensuite, comme quand l'œil
   s'habitue. L'ancien décor dessiné ne se montre jamais en attendant.

<a id="v08"></a>
## v0.8 · Impressionner tout de suite

### À faire, dans l'ordre

| Lot | Ce qu'on verra | Fini quand |
|---|---|---|
| **C241 · Une vraie forêt** (accepté le 29 décembre) | Les Bûches dans une forêt photographiée : pins dans la brume passés en nuit, sol d'aiguilles, pierres et bois mort scannés, troncs à vraie écorce. Plus d'arbres à facettes, d'herbe en piquants ni de lune découpée | À côté d'une photo de feu de camp, on ne cherche plus ce qui est faux ; paquet chargé après le feu, 8 Mo au plus |
| **C242 · De vraies bûches** (accepté le 29 décembre) | Écorce et bout scié scannés, charbon craquelé et cendre d'après photo, silhouette irrégulière, braises qui ne sont plus des billes | Gros plan comparé à une photo, à froid, à mi-feu et en braises |
| **C243 · Une flamme filmée** (accepté le 29 décembre) | Base transparente et bleutée, cœur surexposé, bords fondus, flou de mouvement ; fini le rideau de cire en Ultra | Comparée image par image aux films de référence de [C210](journal/C210.md), dans les trois qualités |
| **C248 · Le vent attise** (accepté le 29 décembre) | Le vent ne fait plus que pencher la flamme : il ravive le bois et les braises, et le feu se redresse plus haut quand la rafale tombe ([C248](journal/C248.md)) | Même rafale, avant et après |
| **C249 · Le feu face aux lois** (accepté le 29 décembre) | Le feu mesuré contre des lois publiées. Le Brasier ne devient plus un anneau vide dans le vent ; deux listes dans l'inspecteur : l'air et le combustible ([C249](journal/C249.md)) | Hauteur, battement, air et combustibles à côté des lois ; écarts écrits |
| **C244 · L'objectif** (fait, image à juger) | Profondeur de champ, exposition, halo et grain d'une vraie caméra, dans le studio et dans les clips ([C244](journal/C244.md)) | Avant/après en mouvement ; coupé tout seul si la machine peine |
| **C245 · Basique d'après le réel** | Le décor et les objets de Basique ne sont plus dessinés : ce sont des images calculées par le moteur 3D, avec leur profondeur. La flamme garde ses gestes | Basique et Équilibré côte à côte : même lieu, même matière |
| **C246 · Cabane, Grange, Arbre** | Vrai bois de charpente, vraie pierre, arbre entier au feuillage scanné, et des proportions justes : plus de maison de poupée | Même contrat |
| **C247 · Bougie, plaine, carrière** | Table, cire, terre et roche d'après scans et photos | Même contrat |
| **C223 · Accueil et catalogue** | Voir [ci-dessous](#accueil) | Un visiteur trouve quoi faire sans aide |
| **C224 · De vraies machines** | Un vrai téléphone, Safari, Windows avec la RTX 4080, un ordinateur modeste | Chaque machine a son essai écrit, défauts compris |

### Déjà faits

| Lot | Ce qu'on voit | État |
|---|---|---|
| **C220 · La clairière** | Fait ([C220](journal/C220.md)) : arbres variés, bouleaux, sapins retombants, fougères, tronc couché, sol et pierres moussues, brume et lune, lumière chaud → froid | Accepté (26 décembre) |
| **C221 · Une flamme plus libre** | Fait ([C221](journal/C221.md)) : grandes langues libres, volutes charnues, calmes et reprises, fumée pyroclastique dense illuminée de l'intérieur et braises ravivées (Bûches, Feu de bois, Brasier) | Accepté (26 décembre) |
| **C218b · Ultra** | Fait sur Mac M4 ([C218b](journal/C218b.md)) : grille XL fidèle à M, fumée pyroclastique C189, ombres portées dynamiques du feu (shadow map cube) et air qui tremble ; passage RTX 4080 à lancer | Accepté sur Mac M4 (28 décembre ; passe RTX 4080 en attente) |
| **C239 · Scènes vitrines HD** | Fait ([C239](journal/C239.md)) : Arbre en feu et Grange en feu en `.glb` + `.ktx2` chargés à la demande en Détaillé/Ultra, ouverture du studio inchangée | Accepté (29 décembre ; passe RTX 4080 en attente) |
| **C240 · Clairière façon Campfire** | Fait ([C240](journal/C240.md)) : portages TSL pur MIT (`vgpu.sh/registry` : ombres radiales polaires 2D, 32 000 aiguilles de pin, micro-relief, vent sans étirement, brume bleue resserrée, lune/bouleaux adoucis, étincelles étirées sur `?foyer=buches`) | Accepté (29 décembre) |
| **C222 · Basique, suite** | Fait ([C222](journal/C222.md)) : occlusion profondeur des flammes/braises, combustion visuelle du bois (carbonisation, cendre, fissures, propagation Cabane, eau/souffle), décor multi-plans en cache avec parallaxe/météo et netteté adaptative RCAS 5-taps MIT | Jugé trop dessin animé (29 décembre) : repris par C245 |

<a id="ultra"></a>
**Contrat d'Ultra (C218b).** Sur la RTX 4080, même cadrage en M, Détaillé et Ultra :

1. La flamme garde la hauteur et la chaleur de M, avec des langues fines, des gros tourbillons et des panaches charnus. La grille L avait perdu cela avant C215 ; vérifier la grille XL.
2. **Fumée pyroclastique dense** ([C189](ROADMAP_FLAME_LAB_2026_12_20.md#image) poussée) sur les Bûches et les grandes scènes : suie épaisse fortement illuminée de l'intérieur par diffusion multiple, opaque en haut.
3. **Vraies ombres portées dynamiques du feu** (shadow map centrée sur le foyer sur les bûches, pierres, arbres et Cabane), air qui tremble et lumière dans la fumée visibles en mouvement.
4. En option, un paquet de décor haute définition (textures `.ktx2`, végétation, rochers), chargé après le feu et réservé à Détaillé et Ultra, prolongé par les scènes vitrines **C239**. Licences vérifiées avant tout ajout.

<a id="accueil"></a>
**Accueil (C223).** Un seul écran, qui se découvre peu à peu, et non trois modes séparés :

- *au repos*, l'interface s'efface après quelques secondes ;
- *au contact*, les trois ou quatre gestes utiles reviennent ;
- *à la demande*, un seul bouton ouvre le studio : caméras, réglages, exports.

Le catalogue met en avant Bûches, Bougie sur table, Cabane, Tornade, Explosion, Brasier et Torche. Lance-flammes,
Fumée, Festival, Couloir, Arène et Chalumeau passent au « Laboratoire », toujours accessibles. Le guide de
première visite valide un effet sur le feu, et non plus la durée d'un clic.

**Cadences visées**, à vérifier sur de vraies machines : 60 images par seconde partout, sauf Basique (30 au
moins) et Ultra en 4K (30). Détaillé et Ultra se jugent en 1440p.

<a id="v09"></a>
## v0.9 · Un feu vivant

| Lot | Ce qu'on verra | Bornes |
|---|---|---|
| **C237 · Charnière**, en premier | Rien de neuf à l'écran, sauf une scène enregistrée qui retrouve son décor, sa météo et son foyer | Document de scène v3 avec migration sûre depuis la v2 ; allumage, bûches et lumière sortis de `FlameCore.ts` ; un lanceur unique pour les bancs |
| **C225 · Petits combustibles** | Le papier d'abord : il existe déjà, caché derrière `?papier=on`. Puis la pomme de pin | Deux matières, pas six |
| **C198 · Une bûche s'affaisse** | Entière, puis creusée et tombée dans les braises | Deux états d'abord, un seul calcul d'obstacle à la rupture, comme pour la Cabane (pistes MIT `fire-spread` et `breakable-rods` de `vgpu.sh/registry` pour propager sur maillage / casser des tiges) |
| **C174 · Déplacer une bûche** | La prendre et la reposer | Après C198 |
| **C226 · L'eau laisse des traces** | Bois et sol mouillés, ruissellement, reprise plus lente | Piste MIT `wetting-history` (double marque film/tache + packing `rgba16float`) |
| **C227 · La météo agit** | Pluie sur le foyer, vent dans les herbes et les branches, brouillard éclairé | Pistes MIT `froxel-volumetric-fog` et `length-preserving-wind-bend` (déjà porté dans C240) |
| **C228 · Le son a un lieu** | Craquements situés, écho propre à la forêt et à la carrière, nuit discrète, vrais silences | |
| **C229 · Rester et s'approcher** | Mode cheminée longue durée avec minuterie ; vue macro sur une fissure, une goutte de cire, une braise | Piste MIT `volume-loop` (`ashfall`) pour mode cheminée très basse conso |
| **C238 · Trois petits défis** | Allumer sous la pluie, tenir trois minutes avec deux bûches, souffler la bougie | Sans nouveau moteur |

Un seul lieu nouveau à cette étape : **chalet** ou **forge**, au choix de l'utilisateur.

<a id="v10"></a>
## v1.0 · Créer et partager

| Lot | Ce qu'on pourra faire |
|---|---|
| **C192 · Rejouer** | Enregistrer dix secondes de gestes depuis un départ propre, puis les rejouer à l'identique |
| **C230 et C231 · Filmer** | Poser des caméras, tracer un mouvement, ralentir, sur une bande de temps simple |
| **C232 · Exporter** | Le direct est fait ([C232a](journal/C232a.md)) ; reste l'**image par image** hors temps réel pour la haute définition (mode cinéma : grille XL, pas de raymarch renforcés, sans la limite des 16 ms), sans saccade même en Ultra, avec le son |
| **C233 et C234 · Garder et partager** | Ses créations, ses favoris, un lien qui les rouvre |
| **C235 · Finition** | Accessibilité, stabilité |
| **C236 · Se montrer** | La bande-annonce, faite avec le studio lui-même |

Deux promesses à ne pas confondre : **rejouer** une séquence recalcule le feu depuis son départ et permet de
changer de caméra ; **garder les dix dernières secondes** (C177.4 du [plan du foyer](ROADMAP_NEON_FOYER_2026_12_14.md))
ne sauve qu'une vidéo d'un feu déjà en cours.

## Au passage

- `npm run studio:palette:browser` s'arrête en route : ses réglages ont rejoint l'inspecteur le 10 décembre.
  À régler avant le verrou de la v0.8.
- `project-status.json` date du 22 décembre : le remettre à jour à chaque verrou.
- `three` est figé sur une version de développement : passer à la r188 publiée dès sa sortie.

## En réserve

Rien n'est supprimé. Chaque piste a sa condition de reprise.

| Piste | Reprise si |
|---|---|
| Path tracing temps réel (reflets exacts, GI multi-rebonds) | un moteur natif Vulkan/DX12 avec RT Cores (RTX 4080) ou Unreal Engine 5.9 est choisi ; hors portée de WebGPU navigateur |
| Autres lieux (plage), autres matières (feuilles, bois humide, cire), propagation à une forêt | la v0.9 est retenue |
| Planches pour Unreal 5.9 (C180), sorties EXR (C197) | un projet Unreal précis en a besoin |
| Pyro-VJ, instrument musical (C193) | l'utilisateur s'en sert |
| Échange avec Particles (P01–P04, C200) | le studio est jugé fini |
| Bureau natif GPUI ou NSH (C199) | un seul des deux est choisi ; Electron reste d'ici là |
| Âge de la fumée (C179) | la fumée sculptée allégée est retenue |
| Techniques neuronales | un gain visible est démontré, avec repli classique |
| Moteur Rust/wasm | gelé depuis le 25 novembre ; il doit seulement continuer à se construire |
| Rattle (C183) | écarté comme outil ; l'idée de contrat sert quand on optimise un calcul |

## Anciens plans

- [Faire mieux que FireyJS, 22 décembre](PLAN_FACE_A_FIREYJS_2026_12_22.md) : comparaison, C187 à C213.
- [Feuille de route du 20 décembre](ROADMAP_FLAME_LAB_2026_12_20.md) : détail de C181 à C200.
- [Le feu de bois interactif, 14 décembre](ROADMAP_NEON_FOYER_2026_12_14.md) : détail de C169 à C180.
- [Studio natif, 2 décembre](FEUILLE_DE_ROUTE_TOUT_2026_12_02.md) : détail de C132 à C165.
