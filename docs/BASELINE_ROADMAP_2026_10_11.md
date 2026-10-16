# Baseline native R0b — 11 octobre 2026

**Matrice 8×2, 80 fenêtres : PASS sur le build courant 64a3/6d4b.**
Portly `tmp_bc25eb4f`, exit 0, terminé à 20:59:51 UTC. Relecture indépendante
`tmp_0522b2ca`, exit 0 : 97 JSON reçus (80 runs, 16 agrégats, matrice),
93 840 intervalles rAF, comptes et percentiles recalculés. Les 40 fenêtres
Safe passent aussi individuellement leurs seuils ; aucune perte de device
ni erreur renderer rapportée. Windows/NVIDIA reste non exécuté.

## Protocole et provenance

macOS ARM64, Electron 44 / Chromium 152, Apple Metal 3 non fallback,
viewport 1600×1000, DPR 1. Cinq répétitions de 20 s nominales par cellule,
après 5 s de chauffe ; une application et un profil utilisateur isolé par run.
Qualité fixe, adaptations désactivées. Safe : grille 64×64×128, 40 pas,
échelle 0,42 ; Équilibré : 80×80×160, 56 pas, échelle 0,7.
Budgets observés dans les samples, source/build/renderer attestés avant/après.
Le rendu par défaut est testé ; le Filtre léger manuel n’est pas activé.

- Build : `64a3659359eb8beed00464f592758e15f7e62b85733343dc7c43584aab53ac9c`.
- Sources : `6d4b5b84b5b8d0dee23fb3ba46de00ff96abc2a8ed003b0a088b12b7ca3e6f67`, 357 fichiers.
- Sorties : `d756bebbcf64e65713c184e07193d2b0124bd57b62759d5fdfae8557595c11cd`, 60 fichiers.
- Matrice : `validation-artifacts/interaction-performance-baseline/v3/64a3659359eb8bee-d756bebbcf64e657/matrix.json`.
- SHA-256 matrice : `7b2d2d82b08196328eba6ffb8d0238318642bf630cac2d433bfe79eaf82cc178`.
- Relecture : `artifacts/native-baseline-2026-10-11/campaign-r1/review.json`.
- SHA-256 relecture : `46dec4b6497db574ef705800b8f4db9cba750731c9a29b73e96dc2a80a0b0d32`.
- SHA-256 lecteur exécuté : `8c39924a2cbd1cf85d733c373b3a734dce8b3a4b181725fbe5e082cab9d9a99e`.

Les raw JSON sont des artefacts locaux ignorés par Git. La référence du
[10 octobre](./BASELINE_ROADMAP_2026_10_10.md) reste historique ; ses valeurs
ne sont pas transférées. Le runtime a été figé pendant toute cette campagne.

## Résultats

Safe conserve médiane FPS ≥55 et p95 rAF ≤20 ms. Équilibré reste mesuré sans
SLA. P95 agrégés Safe : 18,2–18,3 ms ; p95 des 40 fenêtres : 17,6–18,4 ms.
Les valeurs de FPS sont les médianes des samples HUD, distinctes des séries
rAF exactes. Le temps abandonné est la somme des cinq fenêtres nominales.

| Scénario | Safe FPS / p95 ms | Équilibré FPS / p95 ms | Temps simulé abandonné Équilibré, s |
| --- | ---: | ---: | ---: |
| Volume vide | 59,95 / 18,3 | 59,95 / 18,3 | 0,099 |
| Émission immobile | 59,95 / 18,2 | 59,95 / 18,3 | 0,192 |
| Turbulence forte | 59,95 / 18,3 | 45,94 / 33,6 | 43,998 |
| Fumée résiduelle | 59,95 / 18,2 | 59,95 / 18,2 | 0,087 |
| Obstacle fermé | 59,95 / 18,3 | 59,95 / 18,3 | 0,102 |
| Rigide sélectionné | 59,95 / 18,2 | 59,93 / 18,3 | 0,713 |
| Huit émetteurs | 59,95 / 18,3 | 52,13 / 33,4 | 14,390 |
| Reset et changement de backend | 59,95 / 18,3 | 59,94 / 18,3 | 0,776 |

La turbulence demande une vitesse de simulation de 1,35 ; les autres scénarios
1. Safe abandonne zéro seconde à la précision affichée, avec résidu numérique
turbulent inférieur à 0,001 s. Équilibré conserve un ralentissement sur
turbulence et huit émetteurs ; aucune promotion de fluidité n’est déduite.
Working set estimé : 64,99 Mio Safe, 126,61 Mio Équilibré. Ces nombres ne sont
pas la VRAM du pilote ni une preuve exhaustive d’absence de fuite.

## Relecture et commandes

`scripts/review-native-baseline-matrix.mjs` recalcule les percentiles depuis
les listes reçues, compare chaque run, les agrégats et la matrice, vérifie
les empreintes du renderer, 97 SHA-256, les grilles/budgets effectifs, la
complétude des séries et l’absence de chevauchement des fenêtres. Les samples
GPU doivent être finis et non négatifs ; les agrégats GPU et mémoire estimée
sont recalculés aussi. Le code du lecteur est contrôlé inchangé avant/après.

- Avant intention : `tmp_d76abfa6`, `validate:project`, provenance et gate native
  courte, exit 0. La gate courte reste distincte des 80 runs standards.
- Préparation `tmp_650b3083`, exit 1 : dossier parent absent, aucune fenêtre
  lancée. Erreur et protocole conservés, préparation corrigée.
- Campagne complète : `tmp_bc25eb4f`, exit 0 ; cinq runs puis agrégat par cellule.
- Relecture après la campagne : `tmp_0522b2ca`, exit 0 ; `node --check`, lecteur
  indépendant et `build-provenance:check`.
- Après consolidation : `tmp_c131b439`, `validate:project` et
  `build-provenance:check`, exit 0, terminé à 21:05:10 UTC.
- Protocoles/reçus : `artifacts/native-baseline-2026-10-11/campaign-r1`.

## Limites et suite

Les intervalles rAF mesurent les callbacks, sans timestamp de présentation
écran ou preuve de latence de queue. Les percentiles GPU Three sont ceux des
samples résolus ; ils ne s’additionnent pas et ne certifient pas un temps GPU
actif pur. Aucun readback volumique ni nouvel instrument GPU par frame ajouté.

Cette gate ferme R0b pour le défaut de ce build, pas R0c, les cinq profils
natifs complets, les options expérimentales, les exports/intégrations ou
R2/R6/R7. La rotation selected-rigid Apple ne remplace pas la campagne relative
Windows 11 / Chrome / Edge / NVIDIA. Toute nouvelle modification runtime
exige une nouvelle certification. Prochaine tranche locale : qualification
restante de rendu/recettes sur build figé, avant une nouvelle modification GPU.
Le mandat complet R0–R7 reste actif.

## Archive qualifiée

`artifacts/native-baseline-2026-10-11/source-qualified-r1` : 357 fichiers runtime,
468 fichiers archivés au total, avec les 97 JSON reçus et vérifiés par SHA-256,
lecteur exécuté, logs et reçus. Empreinte runtime exacte **6d4b** ; job
`tmp_184b5cbe`, exit 0. Index SHA-256
`2d8f62ddb487f42082d912e4ff73d6c766ffdcd0aa43ea9d65d74527df810879`.
Archive de sources/preuves, sans paquet autonome. Les copies documentaires
archivées précèdent l’ajout de ce pointeur, sans changement des sources runtime.
Le protocole provisoire de `campaign-r1/protocol` est conservé comme historique ;
le lecteur final exécuté et son empreinte sont dans cette archive qualifiée.
