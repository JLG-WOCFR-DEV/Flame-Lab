# Essai C39 — GPUI / wgpu

Essai isolé, pas un nouveau runtime produit. Aucun import de `flame-core` / C38.
Tous les effets sont visuels. Le bilan et les mesures sont dans
[`C39.md`](../../docs/refonte/journal/C39.md).

## Construire les deux exécutables

Le commit Zed demande Rust **1.98.1**. Build natif vérifié avec
**nightly-2026-10-18**, déjà installé, et le SDK macOS présent. Aucune
installation système effectuée pendant C39. Le stable 1.97.1 présent échoue
sur une API de `gpui_macos`.
Depuis la racine :

```sh
export CARGO_TARGET_DIR=artifacts/refonte/C39/target
cargo +nightly-2026-10-18 build --release --locked --manifest-path crates/flame-shell-gpui/Cargo.toml
cargo +nightly-2026-10-18 build --release --locked --manifest-path crates/flame-shell-egui/Cargo.toml
```

Ou `crates/flame-shell-gpui/build.sh`. Depuis la fusion avec S1, les deux shells
sont exclus de l’espace de travail du cœur (`Cargo.toml` racine) : chacun est
sa propre racine Cargo, avec un verrou élagué depuis celui de C39, aux mêmes versions.
Ne pas construire avec un `target/` à la racine, que le manifeste de ce dépôt
considérerait comme des sources.

```sh
artifacts/refonte/C39/target/release/flame-shell-gpui
artifacts/refonte/C39/target/release/flame-shell-egui
```

Quitter la fenêtre termine le processus. Les ressources appartiennent à chaque
shell et sont relâchées par RAII. Sous GPUI, la sous-vue est retirée à la fermeture.
Les essais ne modifient ni préférences du studio ni scènes sauvegardées.

## Voies examinées

Zed est fixé à `d93bf740852672fb299fcbdba3af1d5fd0253e92` (Apache-2.0 pour
les crates GPUI). Les sources de référence sont accessibles à ce commit :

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

## Texte natif : configuration corrigée lors de la reprise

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
Pour reproduire les contrôles visuels via Portly, après `package-apps.py` :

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

La même implémentation Rust de l'interface est compilée via `gpui_web`.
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
`RUSTC_BOOTSTRAP=1` est limité à la compilation web : ce commit GPUI active
`parking_lot/nightly`. Ce n'est pas une qualification d'une chaîne stable.
Servir `artifacts/refonte/C39/web/` uniquement avec un serveur Portly dédié
(port ≥5200). Ne pas utiliser le serveur principal sur 5199.

## Provenance

Le code du banc et les shaders sont originaux C39. GPUI n'est pas modifié.
La police IBM Plex Sans Regular vient de `assets/fonts/ibm-plex-sans/` au même
commit Zed ; [licence OFL 1.1](assets/IBMPlexSans-LICENSE.txt) incluse.
wgpu et egui/eframe : MIT ou Apache-2.0. Les versions transitives et les SHA
Git sont figés dans le verrou commité ; aucune adaptation d'un shader tiers.

Le moteur texte Apple utilise `zed-font-kit` 0.14.1-zed, commit
`94b0f28166665e8fd2f53ff6d268a14955c82269`, licence MIT ou Apache-2.0,
avec CoreText. Les 35 packages ajoutés au verrou par la reprise n'ont remplacé
aucune version précédemment verrouillée.
