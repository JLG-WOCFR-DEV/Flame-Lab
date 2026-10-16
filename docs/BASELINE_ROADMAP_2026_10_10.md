# Baseline native de la roadmap — 10 octobre 2026

**Matrice 8×2 complète, 80 fenêtres : PASS dans le protocole exact-rAF.**
Portly `tmp_eb5a8319`, exit 0, terminé à 00:35:09 UTC. Les 80 rapports et
16 agrégats partagent le build et son renderer attesté avant/après. Aucun
device perdu ni erreur renderer rapportés. Machine : macOS ARM64,
Electron 44 / Chromium 152, Apple Metal 3 non fallback, viewport 1600×1000,
DPR 1. La gate Windows 11 / Chrome / Edge / NVIDIA reste ouverte.

## Provenance

- Build : `206829bca056d260b833a663b8a8a14518ec25b1a77f037a4967f19539658106`.
- Sources runtime : `7769753d8430233fec04bdfa6418b08c14c5ba4ea4ce934c2d3d4988d618ad0b`.
- Outputs : `156eb2397db1bc35252289d15b8663e391e3a5844634c5f8bda64ca48ae224d6`.
- Matrice : `validation-artifacts/interaction-performance-baseline/v3/206829bca056d260-156eb2397db1bc35/matrix.json`.
- SHA-256 de la matrice : `e89226e901e64a16c31a25958db14b9902fe8f99a485742cd3a419bf0dc6eaca`.

Les rapports bruts sont des artefacts locaux ignorés par Git. Le build était
figé pendant les mesures. Toute modification runtime ultérieure exige sa
propre certification ; cette preuve reste attachée aux empreintes ci-dessus.

## Résultats

Cinq répétitions de 20 s par cellule, après 5 s de chauffe. Safe utilise
64×64×128 ; Balanced 80×80×160. Adaptation désactivée, qualité fixe. Budget
Safe inchangé : médiane ≥55 FPS, intervalle rAF p95 ≤20 ms. Balanced reste
mesuré sans SLA. Les pertes ci-dessous sont la somme des cinq fenêtres.

| Scénario | Safe FPS / p95 ms | Balanced FPS / p95 ms | Temps simulé abandonné Balanced, s / 100 s réelles |
| --- | ---: | ---: | ---: |
| Volume vide | 59,95 / 18,3 | 59,94 / 18,3 | 0 |
| Émission immobile | 59,95 / 18,2 | 59,94 / 18,3 | 0,103 |
| Turbulence forte | 59,95 / 18,4 | 48,78 / 33,7 | 37,017 |
| Fumée résiduelle | 59,95 / 18,2 | 59,94 / 18,2 | 0,053 |
| Obstacle fermé | 59,95 / 18,3 | 59,95 / 18,3 | 0,135 |
| Rigide sélectionné | 59,95 / 18,4 | 59,94 / 18,3 | 0,093 |
| Huit émetteurs | 59,95 / 18,4 | 53,50 / 33,4 | 12,259 |
| Reset et changement de backend | 59,95 / 18,4 | 59,94 / 18,3 | 0,141 |

La turbulence demande une vitesse de simulation de **1,35** ; les autres
scénarios demandent 1. La comparaison temps simulé / temps réel doit tenir
compte de cette demande. Safe abandonne zéro seconde à la précision affichée
(résidu numérique turbulence inférieur à 0,001 s). Working set estimé :
64,99 MiB Safe et 126,61 MiB Balanced ; ce n’est pas une mesure de VRAM du
pilote ni une preuve exhaustive d’absence de fuite.

## Interprétation et suite

La gate de cadence **rAF** Safe passe dans ses huit scénarios. Les intervalles
rAF ne mesurent pas la présentation effective à l’écran ni la latence de la
queue GPU. Les percentiles GPU compute/render de la télémétrie Three portent
sur les dernières frames résolues et ne doivent pas être additionnés. Les
samples HUD des 80 rapports ne contiennent aucune durée GPU négative. Cela
ne certifie pas les timestamps internes de toute nouvelle fixture : le rejet
R2b est documenté dans le [journal](./EXECUTION_ROADMAP_IA_2026_10_10.md).

Balanced turbulence et huit émetteurs justifient un diagnostic séparant coût
du rendu, transport et pression, avec temps simulé conservé. Les seuils Safe
restent inchangés. F1–F5 et l’optique restent expérimentaux et désactivés par
défaut ; la matrice n’est pas leur campagne de promotion visuelle.
