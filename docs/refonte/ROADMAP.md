# Flame Lab · Feuille de route

**La seule à suivre.** Mise à jour le 25 décembre 2026. Elle remplace l'ordre des quatre plans
précédents ([liste en bas](#anciens-plans)), qui restent la référence pour le détail technique d'un lot.

**La cible.** Un feu aussi beau qu'un vrai, qu'on allume, nourrit, ravive et éteint soi-même.
Tous les effets sont visuels.

## Règles

1. Un lot = une chose que l'utilisateur voit ou entend.
2. Une remarque de l'utilisateur passe devant la suite de la liste.
3. Pas plus de trois lots d'image ou de son d'affilée sans son avis.
4. Pas de campagne de mesures sans un défaut visible à corriger.
5. Le découpage du code se fait au passage, dans le lot qui en a besoin.

## À juger

Livrés et vérifiés sur le Mac M4, sans avis de l'utilisateur pour l'instant.

| Lot | À regarder |
|---|---|
| [C214](journal/C214.md) | L'écran dégagé : trois outils, un menu « Plus », une ligne en bas |
| [C213](journal/C213.md) | L'allumette et la prise du feu ; **le son** |
| [C212](journal/C212.md) | Tornade et Explosion ; **le son** |
| [C211](journal/C211.md) | Eau sur les bûches, poudres, explosion, vapeur ; **le son** |
| [C209](journal/C209.md), [C203](journal/C203.md) | L'effondrement de la cabane ; la difficulté du jeu |
| [C207](journal/C207.md), [C202](journal/C202.md) | La bougie qui fond, sa durée |
| [C206](journal/C206.md) | Le guide de la première visite : texte et rythme |
| [C204](journal/C204.md) | La bande-annonce de 30 s |
| [C188](journal/C188.md) | La Torche en nappes |

## Prochains lots, dans l'ordre

### 1. C215 · Retouches qui sautent aux yeux

- L'allumette paraît trop grande ; le petit bois est trop régulier.
- Les planches de l'Explosion sont trop claires à côté de la fumée sombre.
- L'arrosoir se réduit à une tige et un cercle : lui donner une vraie forme.
- En grille L, le feu de l'accueil est plus terne et le bois moins brûlé qu'en M ([C204](journal/C204.md)).

**Fini quand** chaque point a son avant/après, et que L est au moins aussi beau que M.

### 2. C216 · Le son des gestes

Le souffle et l'eau qui coule sont muets. Leur donner un son, puis équilibrer tous les bruits entre
eux. **Fini quand** l'utilisateur les a écoutés : un test ne peut pas le faire à sa place.

### 3. C177 · Un feu qu'on laisse vivre

- Une poche de sève éclate de temps en temps : claquement, éclair et étincelles au même endroit.
- Accélérer le temps du bois sans affoler la flamme : une bûche devient braise en 20 secondes.
- Mode cheminée : plein écran, sans boutons, avec le son. Un geste rend la main.

**Fini quand** on a envie de regarder dix minutes sans rien toucher.

### 4. C217 · Un lieu par grande scène

Bûches, Tornade et Explosion partagent la même clairière. Donner aux deux dernières un sol dégagé et
sombre, à elles. **Fini quand** on reconnaît la scène sans lire son nom.

### 5. C218 · Les deux bouts : petite et grosse machine

- **Basique** : des langues de feu étirées et des bûches reconnaissables au lieu de halos ronds
  (C186b–c du [plan du 20 décembre](ROADMAP_FLAME_LAB_2026_12_20.md#perf)).
- **Détaillé et Ultra** : essai sur la RTX 4080, avec une fumée sculptée moins coûteuse (C189, même plan).

**Fini quand** Basique donne envie de jouer, et qu'Ultra montre un détail qu'on ne voit pas en M.

### Au passage

- `FlameCore.ts` dépasse 3 000 lignes : sortir ce qui touche au foyer dans le premier lot qui y travaille.
- `npm run app:explosion` échoue depuis avant C214 : la gerbe de l'outil Explosion monte à 65 % du cadre,
  son seuil de 42 % date de C9. Choisir la hauteur voulue, puis remettre le test d'accord.
- `npm run studio:palette:browser` s'arrête en route : ses réglages de palette ont rejoint l'inspecteur le
  10 décembre. Le remettre à jour au prochain lot qui touche la palette ; son cadrage (`--framing`) passe.
- `three` est figé sur une version de développement : passer à la r188 publiée dès sa sortie.
- Déplacer une bûche en feu (C174) et l'affaissement du charbon (C198) attendent l'avis sur C177.

## En réserve

Rien n'est supprimé. Chaque piste a sa condition de reprise.

| Piste | Reprise si |
|---|---|
| Rejouer une séquence de gestes (C192), autres mini-scènes (C191) | le mode cheminée est retenu |
| Planches pour Unreal 5.9 (C180), sorties EXR (C197) | un projet Unreal précis en a besoin |
| Pyro-VJ, instrument musical (C193) | l'utilisateur s'en sert |
| Échange avec Particles (P01–P04, C200) | le studio est jugé fini |
| Bureau natif GPUI ou NSH (C199) | un seul des deux est choisi ; Electron reste d'ici là |
| Âge de la fumée (C179) | la fumée sculptée allégée est retenue |
| Moteur Rust/wasm | gelé depuis le 25 novembre ; il doit seulement continuer à se construire |
| Rattle (C183) | écarté comme outil ; l'idée de contrat sert quand on optimise un calcul |

## Anciens plans

- [Faire mieux que FireyJS, 22 décembre](PLAN_FACE_A_FIREYJS_2026_12_22.md) : comparaison, C187 à C213.
- [Feuille de route du 20 décembre](ROADMAP_FLAME_LAB_2026_12_20.md) : détail de C181 à C200.
- [Le feu de bois interactif, 14 décembre](ROADMAP_NEON_FOYER_2026_12_14.md) : détail de C169 à C180.
- [Studio natif, 2 décembre](FEUILLE_DE_ROUTE_TOUT_2026_12_02.md) : détail de C132 à C165.
