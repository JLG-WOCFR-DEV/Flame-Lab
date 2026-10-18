# Exports du défaut après intégration du lissage — R5

Campagne commencée le 12 octobre 2026. Les sept recettes passent leurs exports natifs sur **bf4c/fe60** : **35 couples / 315 téléchargements / 1 440 PNG de séquence**, reçus et relus. Les 35 cas sont de nouvelles réceptions ; aucun reçu Safe historique n’est réutilisé. Le lissage reste désactivé dans la provenance froide et les configurations relues. La [baseline générale](./BASELINE_DEFAUT_LISSAGE_R0B_2026_10_12.md) conserve sa portée distincte.

| Famille | Recettes | Profils | Parcours / PNG |
| --- | --- | --- | --- |
| Sources | Jet animé, Vortex, Impulsion, Fumée soufflée | Faible, Safe, Équilibré, Référence, Haute | 20 / 480 |
| Scènes guidées | Nappe, Bois, Pièce | Les cinq mêmes profils | 15 / 960 |

Les sources produisent 24 frames à 2 FPS sur 12 s ; les scènes guidées 64 à 2 FPS sur 32 s. Grilles, pas, échelle et pression prescrits/effectifs sont contrôlés. La méthode PNG est `scene-coverage-transmittance-max-emission-v1`, également dans les atlas. Scène/autosave **9**, configuration **1**, bundle **2** ; aucun moteur, shader, solveur ou format modifié pendant cette campagne.

## Reçus et restauration

Chaque couple reçoit neuf téléchargements : ZIP/CRC, pixels décodés, configuration/bundle, sources/forces et fichiers des modèles sont relus. Les trois stills restaurés par cas sont exacts en pixels. Annulation bouton, Escape et échec d’encodage ne produisent aucun téléchargement partiel. Pièce conserve les assertions de collision stable après capture, erreur d’encodage et configuration. Le consommateur HTML relit les PNG reçus, vérifie cadence, pause/reprise et fonds clair/sombre.

Deux pilotes Jet/Pièce Safe passent d’abord (`tmp_69cd1e89`, exit 0), 18 téléchargements et 88 PNG. Le premier essai refuse un import de constante mal nommé avant lancement d’Electron (`tmp_a23d504d`, exit 1) ; code en échec et logs restent conservés. Le nom est corrigé vers `VOLUME_SCENE_SCHEMA_VERSION`, réellement exporté. Les scripts contrôlent maintenant la version courante de scène et le booléen de lissage faux, sans desserrer les seuils.

L’ancien raccourci des trois Safe guidés est réservé à l’option explicite `--reuse-safe-receipts`, avec ses gardes d’identité/hash. Le défaut reçoit des fichiers frais ; le lecteur vérifie le choix et calcule les nombres réutilisés/nouveaux depuis les reçus. Sa corruption est testée. Les lecteurs complets conservent dix gardes source et treize gardes guidés.

## Identité et commandes

Build **bf4ca0f30b77e9d71fb08c69d3a407b751c77f7a7d0a2e8971d25b2d149d76ad**, sources **fe60252d60eccd22ee69970a7410785ad89f9c45d7c2af3a09fbcb287da3218f** (360 fichiers), sorties **d03903832683113eac9b34700bc1ae3462f6e6a9102fe988d53b5e05cc7da463** (61 fichiers hors manifeste). Les protocoles sont identiques avant/après chaque matrice. Validation préalable du projet et provenance passent avant les exports ; la provenance est vérifiée de nouveau à la fin.

Campagne native **tmp_29f9bd10**, exit 0. Sources : 2026-10-12T21:29:52.182Z–2026-10-12T21:46:04.664Z. Guidées : 2026-10-12T21:46:05.794Z–2026-10-12T22:10:15.235Z. Le runtime reste identique à la baseline bf4c/fe60.

- Sources : `artifacts/native-emission-exports-2026-10-12/source-full-r1/report.json`, SHA **ea31ae14b93c89ba73287078d6d80bf57e9a93fc523233e07817f02c3ec39040** ; revue SHA **66a236577829423c9ea349353421701f1939f315ccb28d529fc47de5f690f80b**.
- Guidées : `artifacts/native-emission-exports-2026-10-12/guided-full-r1/report.json`, SHA **19398cf5c4d39cc09db0a4b4324a02c8f5166bbe737025fae0f44a140d937711** ; revue SHA **b6d8d027961f107f5a5647b44dea751badbc7bdfc869d3d30e60e5498d3520d3**.

## Portée et conservation

Cette preuve qualifie les **exports par défaut sur les cinq profils**, pas toutes les fonctions runtime, les options actives, le cycle visuel final, le cache d’éclairage natif, le réimport GPU, le checkpoint portable, la physique ou Windows/NVIDIA. L’intégration hôte partagé/compilé doit encore être rejouée avec ces nouvelles entrées. Les [exports c9f0/4465](./EXPORTS_ALPHA_NATIFS_5_PROFILS_R5_2026_10_12.md) restent historiques. Le mandat R0–R7 demeure ouvert.

Archive prévue après validation finale et intégrité : `artifacts/native-emission-exports-2026-10-12/evidence-qualified-r1`, avec référence vérifiée au runtime/dist bf4c/fe60 de `artifacts/emission-option-native-2026-10-12/evidence-qualified-r1`. Reçu `operations/archive-result.json` ; paquet non autonome.
