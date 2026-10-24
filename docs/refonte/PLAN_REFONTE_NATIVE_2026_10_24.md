# Plan de refactoring natif — Rust, wgpu, GPUI

24 octobre 2026. Proposition de l’orchestrateur, à la demande de l’utilisateur : « prépare un refactoring, tu peux te permettre d’utiliser Rust, WebGPU, GPUI, si on peut améliorer l’app. Pas de GitHub Actions. » Rien n’est engagé avant les deux essais de la phase 1 et l’accord de l’utilisateur.

## 1. Constat

- **Le goulot est le GPU.** Le rendu volumique et le solveur dominent le temps par image (C17, C18). L’interface React n’est pas en cause.
  - Le cœur passe par Three.js TSL : graphe de nœuds compilé au démarrage, environ 900 Ko de moteur, peu de contrôle sur les passes.
  - Les limites rencontrées viennent de là : quatre canaux scalaires pleins, donc pas de place pour la vapeur ; passes non fusionnées ; compilation au démarrage ; pas de vrai test GPU hors navigateur.
- **La vérification coûte cher.** Chaque mesure GPU exige Chrome visible, Playwright, Portly et un verrou. Les mesures sont lentes et instables sur une machine partagée.
- **L’app de bureau est lourde.** Le paquet Electron fait 332 Mo (C31) et embarque un navigateur entier pour afficher une seule scène.
- **Le look validé est l’actif principal.** Six recettes approuvées (C23, C25, C27) : toute refonte doit le reproduire, mesures à l’appui.

## 2. Ce qu’on peut gagner, et ce qui reste à prouver

| Gain attendu | Mécanisme | À prouver par |
| --- | --- | --- |
| Moins de temps GPU par image | WGSL écrit à la main : passes fusionnées, `f16`, sous-groupes, textures `r32float` en lecture-écriture | Essai S1, temps GPU apparié contre TSL |
| Démarrage plus court | Pas de compilation de graphe TSL ; cache de pipelines en natif | Essai S1, chronométrage |
| Nouveaux effets | Disposition libre des champs : vapeur, fumée colorée, braises en particules | Phase 4 |
| Tests GPU rapides et sans navigateur | `cargo test` avec un device natif sans fenêtre, miroirs CPU en Rust | Phase 2 |
| App de bureau légère | Binaire natif à la place d’Electron | Phase 3 |
| Même cœur pour le web et le bureau | wgpu compilé en natif et en wasm (WebGPU), comme [Rerun](https://github.com/rerun-io/rerun/blob/main/ARCHITECTURE.md) | Essai S1 |

Rien de ceci n’est acquis. Chaque gain est mesuré avant de poursuivre.

## 3. Architecture cible

Un espace de travail Cargo dans ce dépôt, à côté du studio TypeScript tant que la parité n’est pas atteinte :

```
crates/
  flame-core/     solveur, combustion, multigrille, émetteurs, obstacles, rendu volumique — wgpu + WGSL
  flame-core/cpu  miroirs CPU (portés de combustion.ts, multigrid.ts, flameShading.ts…) et leurs tests
  flame-wasm/     liaison wasm-bindgen qui implémente la façade FlameCore actuelle (remplacement à chaud dans le studio web)
  flame-bench/    banc natif sans fenêtre : pas, timestamps GPU, images de référence
  flame-app/      app de bureau native (GPUI ou eframe, selon l’essai S2)
```

- **Un seul cœur** pour le web et le bureau. Le studio React actuel garde son interface, son accessibilité (C30) et ses tests (C36). Il change seulement de moteur, derrière la même API `FlameCore`.
- **Bureau** : GPUI si l’essai S2 montre qu’on peut y intégrer le viewport wgpu sans copie CPU et à 60 fps ; sinon eframe/egui, éprouvé avec wgpu en natif et en web. Le binaire remplace Electron. Si `gpui_web` tient, la même interface GPUI pourra aussi remplacer à terme le studio React dans le navigateur.
  - À reprendre : liens profonds `flame-lab://`, document de scène v1 (format inchangé, via `serde`), son.
- **Pas de GitHub Actions** : les contrôles restent locaux. `npm run validate:project` est complété par `cargo test` et `cargo clippy` dans un même script, par exemple `npm run check:all` ou `cargo xtask check`.

## 4. Phases

### Phase 0 — socle (en cours)

- **C34**, sortie du legacy : en cours. Le studio TypeScript allégé sert de référence pendant le portage.
- **C37**, banc de non-régression des recettes : il devient l’**oracle de parité** du portage. Mêmes indicateurs en temps simulé sur 60 s, appliqués au moteur TS puis au moteur Rust.
- **C36**, tests navigateur unifiés : conservés, car le studio web reste.
- **C35**, CI GitHub Actions : **annulé** (« pas de GitHub Actions »).

### Phase 1 — deux essais courts, décisifs

- **S1, cœur wgpu.** Porter en Rust et WGSL un pas de solveur complet et le raymarch, sur la recette Bois en M, avec les mêmes paramètres.
  - Le faire tourner en natif sans fenêtre et dans Chrome via wasm.
  - Mesurer le temps GPU par section (timestamps) contre le moteur TSL actuel, ainsi que le démarrage.
  - **Porte** : temps GPU au moins égal à TSL et image comparable à la référence C37. Sinon, on arrête et on garde TSL.
- **S2, interface native.** Une fenêtre GPUI sur macOS avec un viewport rendu par wgpu, des contrôles par-dessus, la souris et le clavier. Comparer avec la même chose en eframe.
  - **Porte** : viewport sans copie CPU et 60 fps stables avec l’interface. Sinon eframe, ou le studio web dans une fenêtre native légère.
  - **Vitalité de GPUI**, mesurée le 24/10 sur le dépôt `zed-industries/zed` via l’API GitHub :

    | Période | Commits (`crates/gpui`) | Auteurs distincts |
    | --- | ---: | ---: |
    | 3 derniers mois | 161 | 62 |
    | 6 derniers mois | 272 | 90 |
    | 12 derniers mois | 606 | 159 |

    Les crates de plateforme sont aussi actives sur 6 mois : macOS 90 commits, Linux 66, Windows 61, `gpui_wgpu` 41. Zed compte environ 92 000 étoiles ; `gpui-component` (Longbridge), environ 18 600. Le projet est vivant et sur une pente montante. Le crate publié sur crates.io est en retard (0.2.2) : on dépendra du dépôt git épinglé.
  - **Fait nouveau** : GPUI a un moteur de rendu **wgpu** (`gpui_wgpu`) et une plateforme **web** (`gpui_web`, wasm). L’essai doit d’abord partager le device wgpu de GPUI avec notre viewport. Si cela marche, et si `gpui_web` tient, une seule interface Rust pourrait couvrir le bureau **et** le navigateur.
  - Le risque reste réel : l’API bouge, et l’intégration d’un rendu 3D tiers n’est pas documentée. L’essai S2 le borne.

### Phase 2 — portage du cœur (engagée le 25/10)

- **Verdicts de phase 1.** S1 (C38) : démarrage −903 ms à froid et −163 ms à chaud, image comparable, GPU web +1,15 % (intervalle bootstrap traversant zéro). S2 (C39) : GPUI retenu sur macOS (p95 16,96 ms, sans copie CPU), eframe en repli.
- **Accord utilisateur (24/10)** : phase 2 validée, critère GPU lu comme une **équivalence à ±3 %**.
- Lots C40 à C44 dans les [briefs](./CODEX_BRIEFS.md) : fondation et miroirs (C40), rendu (C41), scène et décors (C42), façade wasm derrière un drapeau (C43), parité et mesures (C44). C37 sert d'oracle de parité.
- En phase 2, le gouverneur, les outils, les recettes et la persistance restent en TypeScript côté studio ; leur port en Rust vient avec l'app native (phase 3).

- `flame-core` complet : multigrille, combustion, émetteurs, outils, obstacles, rendu, gouverneur.
- Miroirs CPU et tests portés depuis `scripts/test-core-*.mjs`.
- `flame-wasm` implémente l’API `FlameCore` : le studio web bascule par un drapeau, puis par défaut une fois la parité C37 atteinte sur les six recettes.
- Mesures C21/C22 rejouées.

### Phase 3 — app de bureau native (selon S2)

- Elle remplace Electron : liens profonds, menus, document de scène, photo, son.
- Paquet signé quand l’utilisateur voudra distribuer.

### Phase 4 — ce que la refonte débloque

- Second champ scalaire : vapeur, fumée claire ou colorée.
- Braises et étincelles en particules GPU.
- Mise à l’échelle temporelle à la place de la demi-résolution de Bois.
- Couche absorbante en haut du domaine, au lieu du plafond qui oblige à régler chaque recette.
- Tiers plus grands en natif.

## 5. Risques

- **Coût du portage** : environ 5 000 lignes de cœur, plus les miroirs et les tests. Il est borné par S1 avant tout engagement.
- **Dérive du look** : contrôlée par C37 en mode parité, avec des images de référence du moteur TS.
- **GPUI encore jeune** : borné par S2, avec le repli eframe ou web.
- **Deux langages pendant la transition** : la façade `FlameCore` reste le contrat entre l’interface et le cœur.

## 6. Ce qui ne change pas

- Les invariants du cœur : effets visuels uniquement, aucune lecture GPU → CPU par image, cycle de vie explicite, miroirs CPU testés.
- Les recettes validées par l’utilisateur.
- Le format de document de scène et les liens de partage.
- La procédure : un essai mesuré avant chaque engagement, et aucune revendication non mesurée.
