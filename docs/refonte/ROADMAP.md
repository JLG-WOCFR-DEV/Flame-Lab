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

Livrés et vérifiés sur le Mac M4, sans avis de l'utilisateur pour l'instant. C214, C215 et C216 sont acceptés (25 décembre).

| Lot | À regarder |
|---|---|
| [C218](journal/C218.md) | Le mode Basique : langues de feu, bûches, bougie, cabane |
| [C217](journal/C217.md) | La plaine de la Tornade, la carrière de l'Explosion |
| [C177](journal/C177.md) | Le mode cheminée, dix minutes ; la sève qui éclate ; le bois accéléré |
| [C213](journal/C213.md) | L'allumette et la prise du feu ; **le son** |
| [C212](journal/C212.md) | Tornade et Explosion ; **le son** |
| [C211](journal/C211.md) | Eau sur les bûches, poudres, explosion, vapeur ; **le son** |
| [C209](journal/C209.md), [C203](journal/C203.md) | L'effondrement de la cabane ; la difficulté du jeu |
| [C207](journal/C207.md), [C202](journal/C202.md) | La bougie qui fond, sa durée |
| [C206](journal/C206.md) | Le guide de la première visite : texte et rythme |
| [C204](journal/C204.md) | La bande-annonce de 30 s |
| [C188](journal/C188.md) | La Torche en nappes |

## Prochains lots, dans l'ordre

### 1. L'avis de l'utilisateur

Trois lots d'image et de son attendent (C177, C217, C218) : la règle 3 s'applique. Ses remarques passent devant la suite.

### 2. C218, seconde moitié · Ultra sur la grosse machine

- **Détaillé et Ultra** : essai sur la RTX 4080, avec une fumée sculptée moins coûteuse
  (C189 du [plan du 20 décembre](ROADMAP_FLAME_LAB_2026_12_20.md#perf)).

**Fini quand** Ultra montre un détail qu'on ne voit pas en M. Basique est livré ([C218](journal/C218.md)).

### Au passage

- `FlameCore.ts` dépasse 3 000 lignes. C177 a sorti ce qu'il ajoutait (`hearthKeeper.ts`) ; l'allumage, les
  bûches ajoutées et la lumière du foyer restent à sortir au prochain lot qui y travaille.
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
