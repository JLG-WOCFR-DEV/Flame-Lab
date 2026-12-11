# Shell GPUI natif — C39 puis C131

Essai mesuré, pas un runtime produit. Depuis C131, la sous-vue Metal du shell
rend le **vrai cœur Rust gelé** (`crates/flame-core`, recette Bois) au lieu de
la scène factice de C39. Tous les effets sont visuels. Mesures et limites :
[`C39.md`](../../docs/refonte/journal/C39.md),
[`C131.md`](../../docs/refonte/journal/C131.md).

- Même `MTLDevice` que GPUI (pointeur vérifié), queue wgpu propre, `NSView`
  sœur sous la vue GPUI transparente avec sa `CAMetalLayer`.
- `Core::for_recipe("bois", M)` rend directement dans le drawable : aucune copie
  CPU d'image, aucune lecture GPU dans la boucle, une image en vol
  (`Fifo`, `desired_maximum_frame_latency = 1`).
- Horloge du studio : pas fixe 1/60 s, deux sous-pas au plus, intervalle borné
  à 0,1 s, dette abandonnée au-delà de 0,25 s.
- Contrôles : glisser (orbite), molette (zoom), Espace (pause), R
  (réinitialiser), H (caméra d'origine), S/M/L (grille, M par défaut).
- Le shell et le cœur partagent `wgpu =30.0.2` sur macOS. Le verrou conserve
  aussi `wgpu` 31.0.1, utilisé par le renderer wgpu de GPUI sur d’autres cibles.

## Construire

GPUI vient de crates.io (**`gpui` / `gpui_platform` 0.3.0**, dépôt
[`zed-industries/gpui`](https://github.com/zed-industries/gpui) tag `v0.3.0`) :
le 9 décembre 2026, Zed a sorti GPUI de son dépôt (zed#68052). Le build par
défaut utilise **nightly-2026-10-18**, déjà installé ; Rust **1.100.1** stable
compile aussi le shell. Sorties sous le `target/` ignoré du
checkout, jamais sous `artifacts/` (partagé entre worktrees) :

```sh
crates/flame-shell-gpui/build.sh        # nice -n 10, -j 4, target/flame/shell-gpui
target/flame/shell-gpui/release/flame-shell-gpui
```

Le shell est sa propre racine Cargo (exclue de l'espace de travail du cœur),
avec son verrou, et dépend du cœur par chemin. `C39_GPUI_CHECK_TEXT=1` vérifie
toujours le système de texte sans ouvrir de fenêtre.

## Mesurer (C130)

`npm run perf:native:c131 -- --rounds=3` alterne natif, wasm et TSL sous le
verrou GPU 47391. Variables du shell : `C131_REPORT` (active le banc),
`C131_WARMUP`, `C131_SECONDS`, `C131_TRACE_FRAMES`, `C131_WINDOW_ORIGIN=x,y`,
`C131_FLOAT=1` (niveau flottant), `C131_TIER`. En mesure, la fenêtre ne prend
jamais le focus (`focus: false`, aucune activation) et le plafond GPUI de
30 i/s des fenêtres inactives est levé (`inactive_frame_interval: None`).
GPUI arrête de dessiner une fenêtre occultée : session verrouillée ou écran
en veille, le banc écrit un rapport « bloqué » au bout de 30 s et quitte.

## Voies examinées

Examen C39 au commit Zed `d93bf740852672fb299fcbdba3af1d5fd0253e92` (Apache-2.0
pour les crates GPUI), avant le passage à GPUI 0.3.0 où `gpui_web`, `gpui_apple`,
`gpui_macos` et `gpui_wgpu` deviennent `gpui_platform_web`, `gpui_platform_apple`,
`gpui_platform_macos` et `gpui_renderer_wgpu`. Sources de référence à ce commit :

- [`gpui_platform`](https://github.com/zed-industries/zed/blob/d93bf740852672fb299fcbdba3af1d5fd0253e92/crates/gpui_platform/src/gpui_platform.rs)
  choisit `MacPlatform` sur macOS, dont le renderer est Metal.
- [`WgpuContext`](https://github.com/zed-industries/zed/blob/d93bf740852672fb299fcbdba3af1d5fd0253e92/crates/gpui_wgpu/src/wgpu_context.rs)
  expose bien `device` et `queue`, mais le
  [`WebPlatform`](https://github.com/zed-industries/zed/blob/d93bf740852672fb299fcbdba3af1d5fd0253e92/crates/gpui_web/src/platform.rs)
  garde son contexte privé. Pas de callback wgpu pour `Element::paint`.
- Pas d'élément public `metal_view` à ce commit. `GPUIMetalView` est une classe
  interne iOS. Ce n'est pas une entrée de viewport macOS.
- [`surface`](https://github.com/zed-industries/zed/blob/d93bf740852672fb299fcbdba3af1d5fd0253e92/crates/gpui/src/elements/surface.rs)
  prend un CVPixelBuffer. Le
  [`MetalRenderer::draw_surfaces`](https://github.com/zed-industries/zed/blob/d93bf740852672fb299fcbdba3af1d5fd0253e92/crates/gpui_apple/src/metal_renderer.rs)
  exige NV12 plein intervalle (assertion), pas RGBA. Une voie IOSurface demanderait
  conversion GPU, gestion des buffers en vol et synchronisation avec sa queue
  privée. Cette voie n'est pas exécutée ; aucun coût ne lui est attribué.

La voie implémentée est une **NSView sœur sous la vue GPUI transparente**,
avec sa propre CAMetalLayer wgpu. Le `MTLDevice` existant de GPUI est retenu
et enveloppé avec `device_from_raw`; une queue wgpu est créée sur ce device.
Les pointeurs de device sont vérifiés à l'exécution. Le compositeur macOS
superpose les deux couches. Il y a deux renderers/queues, un seul MTLDevice et
un seul wgpu Device. Ce n'est pas la voie `gpui_wgpu` commune bureau/web.
Aucun pixel/volume n'est copié par le CPU. Le coût de composition système n'est
pas inclus dans les timestamps du viewport.

## Texte natif : configuration corrigée lors de la reprise (C39)

Les textes absents du premier essai venaient de **notre configuration Cargo** :
`gpui_macos` sélectionne `NoopTextSystem` sans sa feature `font-kit`.
Activer seulement les defaults de `gpui` et `gpui_platform` ne suffit pas à
cette épingle. Comme les exemples officiels, le banc active maintenant
**`gpui_platform/font-kit`**, qui transmet à `gpui_macos` puis `gpui_apple`.
`runtime_shaders` reste activé. Aucune correction amont n'est nécessaire.

Les captures UI seule puis viewport montrent tous les textes. Recettes,
tiroir, souris, molette, Tab et curseur au clavier ont été exercés.
L'ancien verdict négatif est retiré ; la campagne corrigée franchit S2 sur le Mac
avec un p95 de 16,96 ms. Voir le journal pour les limites de cette qualification.

Au démarrage macOS, le banc refuse désormais un text system sans famille de
police, avant l'allocation du viewport. Contrôle rapide, sans fenêtre :

```sh
C39_GPUI_CHECK_TEXT=1 artifacts/refonte/C39/target/release/flame-shell-gpui
```

Résultat observé : `C39_TEXT_SYSTEM fonts=194`. Cela détecte `NoopTextSystem`,
mais ne remplace pas la vérification visuelle des glyphes.
*Historique C39* : la scène factice, `C39_GPUI_UI_ONLY` et `C39_STEPS` ont été
retirés par C131 ; `probe.mjs` et les chemins `artifacts/refonte/C39/` décrivent
l'essai d'origine. Pour reproduire alors les contrôles visuels via Portly, après `package-apps.py` :

```sh
C39_GPUI_UI_ONLY=1 node crates/flame-shell-gpui/probe.mjs
C39_STEPS=512 node crates/flame-shell-gpui/probe.mjs
```

`probe.mjs` prend le verrou GPU et borne le processus à 120 s ; fermer la fenêtre
termine normalement le contrôle. `C39_GPUI_UI_ONLY=1` ne crée pas notre viewport.
Vérifier le succès du verrou et le PID vivant avant d’attacher un outil qui peut
relancer automatiquement l’app. Pour les captures OS, identifier la fenêtre
principale et capturer son ID sans activation implicite par nom ; voir la réserve
sur les captures dans le journal.

## Interface web

La même implémentation Rust de l'interface est compilée via `gpui_platform_web`
(tiré par `gpui_platform`).
Les defaults natifs sont conservés ; `gpui_platform` reste explicitement sans
defaults sur wasm afin de garder `single_threaded_web()` sans COOP/COEP.
Le viewport affiche explicitement la limite de l'API ; aucun second device
WebGPU n'est créé pour masquer ce manque. Le bonus « même viewport web » ne
peut donc pas être attribué à cet essai.

```sh
C39_WASM_BINDGEN="$PWD/artifacts/refonte/C39/wasm-bindgen-0.2.129-aarch64-apple-darwin/wasm-bindgen" \
    crates/flame-shell-gpui/build-web.sh
```

Le CLI local téléchargé correspond exactement au crate wasm-bindgen 0.2.129.
`RUSTC_BOOTSTRAP=1` est limité à la compilation web : GPUI 0.3.0 active
`parking_lot/nightly`. Ce n'est pas une qualification d'une chaîne stable.
Servir `artifacts/refonte/C39/web/` uniquement avec un serveur Portly dédié
(port ≥5200). Ne pas utiliser le serveur principal sur 5199.

## Provenance

Le code du banc et les shaders sont originaux C39. GPUI n'est pas modifié.
La police IBM Plex Sans Regular vient de `assets/fonts/ibm-plex-sans/` au commit
Zed d’examen ; [licence OFL 1.1](assets/IBMPlexSans-LICENSE.txt) incluse.
wgpu et egui/eframe : MIT ou Apache-2.0. Les versions transitives et les SHA
Git sont figés dans le verrou commité ; aucune adaptation d'un shader tiers.

Le moteur texte Apple utilise `zed-font-kit` 0.3.0 (crates.io, auparavant
0.14.1-zed au commit Git `94b0f28166665e8fd2f53ff6d268a14955c82269`), licence MIT
ou Apache-2.0, avec CoreText.
