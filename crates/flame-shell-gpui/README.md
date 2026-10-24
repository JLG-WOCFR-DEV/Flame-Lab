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
export CARGO_RESOLVER_LOCKFILE_PATH=crates/flame-shell-gpui/Cargo.lock
export CARGO_TARGET_DIR=artifacts/refonte/C39/target
cargo +nightly-2026-10-18 build --release --locked
```

Ou `crates/flame-shell-gpui/build.sh`. Le déplacement du verrou est une option
stable de Cargo 1.97, nécessaire pour garder les fichiers du lot dans son
périmètre. `Cargo.toml` racine ne fait que déclarer les membres du workspace.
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

## Limite native observée

Le viewport et les contrôles géométriques s'affichent, mais les textes natifs
restent invisibles sur le Mac de qualification. Le défaut persiste avec IBM
Plex Sans et la police système ; la version finale utilise la police système
sur macOS et IBM Plex Sans sur le web.

`C39_GPUI_UI_ONLY=1 <binaire>` crée seulement l'UI GPUI, sans initialiser notre
viewport/device wgpu. Ce contrôle reproduit le défaut. Aucune correction de
GPUI amont n'est embarquée : l'essai est conservé comme résultat négatif S2,
même si la dernière campagne passe le seuil de cadence. Voir le journal.

## Interface web

La même implémentation Rust de l'interface est compilée via `gpui_web`.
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
