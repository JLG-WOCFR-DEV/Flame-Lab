# Intégration Three.js du défaut après le lissage

Les **35 paires natives fraîches bf4c/fe60** passent dans l'hôte renderer/device partagé puis dans **35 consommateurs compilés**. Les entrées sont celles de l'[archive d'exports courante](./EXPORTS_DEFAUT_LISSAGE_R5_2026_10_12.md), reçues dans l'application puis relues : Jet animé, Vortex, Impulsion, Fumée soufflée, Nappe, Bois et Pièce, sur les cinq profils. Le moteur principal reste figé ; le lissage, les autres options expérimentales et le cache restent désactivés.

## Hôte partagé

Chaque paire redémarre à temps simulé zéro, en pause et à champs froids. Deux replays de 360 sous-pas atteignent trois secondes simulées : **245 paires de hashes de champs GPU niveau 0**, états VFX des sources finies et **175 PNG** relus. Les 70 A/A et 35 paires de pixels de replay sont exactes. Source, forces, balayage et transformation du modèle restent conformes aux données reçues. La collision de Pièce est prête aux points contrôlés.

Le renderer, le device, les objets et l'animation de l'hôte sont préservés. Huit gardes d'import/ownership et trois répétitions de lifecycle passent ; aucune texture possédée vivante ni double destruction dans le protocole. Les payloads volumétriques bruts ne sont pas conservés : cette preuve porte sur les observations et hashes enregistrés, sans qualification de tous les champs.

## Consommateurs compilés

Les 35 consommateurs reçoivent les fichiers natifs par l'entrée fichier, jouent au moins trois secondes, puis produisent **70 téléchargements et 140 PNG**. Configurations, bundles, assets, paramètres, pause à zéro et source froide sont relus indépendamment. Version invalide, annulation pendant un compute réellement soumis, retrait avant fin de fence GPU, nouvel import et conservation de l'hôte passent. Le parcours à 560 pixels conserve absence de débordement horizontal et focus de l'entrée fichier.

Scène/autosave **9**, configuration **1**, bundle **2**. Les lecteurs contrôlent aussi le booléen de lissage faux ; aucun format, moteur ou shader n'est modifié dans cette tranche. Les anciennes preuves c9f0/4465 restent [historiques](./INTEGRATION_ALPHA_7_RECETTES_R5C_2026_10_12.md).

## Protocole et identité

Les attentes de build, sources et sorties sont explicites et indépendantes des rapports relus. Les trois identités doivent être fournies ensemble lorsqu'elles sont surchargées ; arguments manquants, dupliqués ou mal formés sont refusés. Les six gardes CLI et le roundtrip passent au préflight. Les chemins d'entrée visent l'archive native immuable, et chaque fichier de protocole/entrée est hashé avant et après les matrices. Les anciens scripts sont conservés sous `before-protocol`.

L'exemple est compilé dans un nouveau dossier d'artefacts et servi par Vite preview via Portly, sans remplacer `dist` ni `public`. Pilote `tmp_30e4003a`, exit 0 : sept recettes Safe/49 paires de hashes GPU et Pièce Safe compilée/deux téléchargements. Matrices complètes `tmp_81103899`, exit 0. Le préflight et les vérifications de provenance passent.

Build **bf4ca0f30b77e9d71fb08c69d3a407b751c77f7a7d0a2e8971d25b2d149d76ad**, sources **fe60252d60eccd22ee69970a7410785ad89f9c45d7c2af3a09fbcb287da3218f**, sorties principales **d03903832683113eac9b34700bc1ae3462f6e6a9102fe988d53b5e05cc7da463**. Sorties compilées de l'exemple **416d3984a1a65bd7e4e0d009f65e79fc0cbdf48d32cd819202eabca30e3db10b** (49 fichiers). Hôte partagé : 2026-10-12T22:20:14.332Z–2026-10-12T22:24:59.061Z. Consommateurs : 2026-10-12T22:25:01.265Z–2026-10-12T22:30:15.608Z.

- Rapport partagé : `artifacts/native-emission-integration-2026-10-13/shared-full-r1/report.json`, SHA **50ea1c4339d7a60d4425847bc78ffd5e912e3779f71c52b07e8d25dc09f2188d** ; revue **c437c8a67b847baf1c2069b09d821fe6f35f1077097ae5deaeeb798ebc6f5516**.
- Rapport compilé : `artifacts/native-emission-integration-2026-10-13/compiled-full-r1/report.json`, SHA **d0681bd1bf60aac4f61ec6611943ae8eb43a86a4e5781aed093a311dc8cf501c** ; revue **0c7581abb18c376c5275b84595589012fa82475148256daafc91d81dd9d89eff**.

## Portée et suite

Cette qualification porte sur l'intégration des sept recettes par défaut, sur la machine locale du protocole. Elle ne qualifie pas les options actives, le cache natif, le cycle visuel final, le checkpoint portable, la performance des consommateurs, la physique ni Windows/NVIDIA. La baseline native du défaut conserve sa portée distincte. Le mandat R0–R7 et la gate rigide Windows restent ouverts ; la prochaine intention locale est le cycle visuel Torche/Jet Safe/Équilibré.

Archive après validation finale et intégrité : `artifacts/native-emission-integration-2026-10-13/evidence-qualified-r1`, avec références vérifiées aux exports natifs et au runtime/dist bf4c/fe60. Reçu `operations/archive-result.json` ; paquet non autonome.
