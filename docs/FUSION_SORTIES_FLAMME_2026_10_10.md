# Fusion des sorties et de la durée de vie de flamme

Date : 10 octobre 2026. Intention isolée de la roadmap R1/R3 : retirer un
passage sur la grille complète sans modifier les champs simulés. Cette
expérience ne remplace pas le travail R4 sur les bornes amorties.

## Implémentation et retour arrière

Le chemin historique produit la fumée/chaleur vers `dyeB`, publie `dyeB`
vers `dyeA`, puis calcule la durée de vie vers `flameA`. Le candidat produit
`dyeB` et `flameA` dans une même passe, puis conserve la publication de dye.
Il lit `dyeA`, `flameB` et `flameSource` : aucune texture n’est simultanément
échantillonnée et écrite dans cette passe. La quantification `RGBA16F` de dye
reste la même. La durée de vie continue de décroître après les sorties.

`setFlamePostEmissionFusion(true)` choisit ce chemin expérimental ; `false`
revient immédiatement au chemin historique. **Défaut false**, sans nouveau
paramètre de scène, texture, buffer, readback normal ou opération React.
Sans sortie fumée/chaleur, la passe historique de durée de vie reste utilisée.
Si le nouveau node manque, le chemin historique reste disponible. La
résolution atomique d’émission ne change pas.

## Parité GPU réellement exécutée

Portly `tmp_1b620208`, exit 0, 03:58:48–04:01:04 UTC. Rapport :
`output/playwright/flame-post-fusion/roadmap-2026-10-10-r1/report.json`.
SHA-256 : `af1e80ccdb9b690b7b81586f79853167bc2fc2cf057aaa99ad3c0a4893af1f1a`.
Sources runtime : `8ba24834e125b868d03bc7121c4c1e778d10c2277d26623fffd98ca62f816d35`.
Sources + fixtures : `b963315dbe6087421ee0301a9cd7d1350e41fd58676d6cd01c4fdc701c458215`,
identiques avant/après. Chrome 154, Apple Metal 3, adaptateur non fallback.

Six entrées synthétiques × quatre grilles (16×16×32, 17×19×33,
64×64×128 et 80×80×160) : combinaison, fumée seule, chaleur seule,
durée de vie nulle, déplétion et saturation. Les valeurs testent notamment
source seule, transport seul, bords, clamp et canaux fuel/âge. SHA-256 des
Float32 décodés identiques pour `dyeA`, `dyeB`, `flameA` ; valeurs finies,
non négatives, durée de vie dans [0,1]. Ce test ne fait pas un bilan physique.

Torche/Jet à 0/1/3/4 s ; Nappe/Bois/Pièce à 0/1/3/6/8/12 s, sur Safe et
Équilibré : **52 checkpoints appariés**, hashes `dyeA`, `flameA`, `velocityA`
identiques. Un dispatch exactement retiré par sous-pas, y compris après la
coupure explicite de source ; collision de la pièce prête. Les fixtures
Torche/Jet conservent leurs budgets historiques 2/40/0,42 sur les deux grilles ;
les scènes guidées emploient les budgets du profil. Ce corpus ne qualifie pas
la performance native des deux profils.

Le retour arrière, les champs disponibles et la scène initiale sont restaurés
à chaque contexte ; moteur et device détruits. Le snapshot portable ne
contient pas la durée de vie : elle est effacée, pas annoncée restaurée.
Aucune erreur WebGPU/page archivée. Pas de certification desktop ou Windows.

`tmp_0e60e12b`, exit 0 : 76 contrôles de cohérence des hashes et huit corruptions
rejetées. Ce garde CPU vérifie le rapport reçu ; il ne réexécute pas le GPU.
Typecheck et compte de dispatch/fallback : `tmp_629aa854`, exit 0.
Validation du projet avant modification : `tmp_56ef15be`, exit 0.

## Protocole de coût fixé avant mesure

Trois scènes guidées × deux profils, cinq fenêtres alternées par mode,
121 frames réelles par fenêtre, deux sous-pas fixes à 1/120 s par frame.
Chaque fenêtre repart de la même scène à 3 s et termine à 5,0166667 s.
Le rendu complet est encadré par deux marqueurs indépendants sur la même queue ;
les temps du pool Three restent des diagnostics, jamais une somme de coût.
L’intervalle inclut les écarts de soumission CPU. Les readbacks sont limités
aux fins explicites de fenêtre. Les champs et images finaux sont archivés.

Avant l’exécution : ratio des médianes et de chaque paire ≤ 1,10, coefficient
de variation des cinq moyennes par mode ≤ 0,20 ; Safe ≥ 55 FPS et p95 ≤ 20 ms.
Équilibré reste sans SLA absolu. Une mesure achevée et cohérente peut donc
conclure NO-GO. Cette fixture exclut React/UI et le catch-up adaptatif : elle
ne remplace pas la matrice native 8×2.

## Résultat de coût — aucune promotion

Portly `tmp_a153e587`, exit 0, 04:01:58–04:06:40 UTC. **7 260 frames,
60 fenêtres et 60 PNG**. Rapport : `output/playwright/flame-post-fusion-cost/roadmap-2026-10-10-r1/report.json`.
SHA-256 : `8707833db22646956675dc5f65f652a5b70f97ab12d1a2e6957dce89ec514889`.
Sources runtime identiques à la parité ; sources + fixtures :
`f8dfc65bdecac42b44710a3725b490556fa25712cd8a6954ad3f5e42e9edca1f`, identiques avant/après.
Le runner incorpore avant mesure les seuils et le SHA du garde de coût.

| Profil / scène | Ratio médian fusion / référence | Verdict du garde |
| --- | ---: | --- |

| Safe / Nappe | 0.998 | coût admissible, gain non démontré |
| Safe / Bois | 1.026 | coût admissible, gain non démontré |
| Safe / Pièce | 1.048 | coût admissible, gain non démontré |
| Équilibré / Nappe | 0.956 | coût admissible, gain non démontré |
| Équilibré / Bois | 0.984 | NO-GO : dispersion / paires |
| Équilibré / Pièce | 1.039 | NO-GO : dispersion / paires |

Safe reste proche de 60 FPS, p95 18,3–18,4 ms. Ce sont les intervalles rAF
de la fixture, pas une nouvelle certification native. Les cinq paires de
Nappe Équilibré favorisent la fusion (ratio médian 0,956), tandis que Safe
ne montre aucun gain général. Bois et Pièce Équilibré dépassent les seuils
de dispersion et de paires : certaines moyennes sont très différentes à
champs identiques. Leur cause reste non identifiée ; aucune réduction de
coût n’est déduite des chiffres favorables.

**Décision globale : NO-GO de promotion.** Un dispatch retiré est démontré,
une accélération générale ne l’est pas. Défaut historique conservé ; la
fusion reste explicitement expérimentale. Pas de nouvelle mesure VRAM :
seuls les compteurs Three suivis restent identiques avant/après. Marqueurs
détruits, champs finaux identiques sur les 60 fenêtres, scène/champs initiaux
restaurés, erreurs WebGPU vides et moteurs/devices détruits.

`tmp_e7938e90`, exit 0 : timestamps bruts recalculés, 60 PNG reçus/décodés,
parité des champs finaux et huit corruptions de coût rejetées ; huit autres
corruptions du corpus de parité rejetées. Ce garde CPU ne constitue pas un
nouveau passage GPU. Les valeurs brutes et `cost-review.json` sont conservés.

## Validation et limites restantes

`tmp_134f92b6`, exit 0, 04:08:53–04:10:25 UTC : `validate:project`,
`typecheck`, `volume-simulation-step:behavior`, `desktop:build`. Le test inclut
le défaut false, le setter, les sorties absentes et le fallback node manquant.
Build : `90f2508764d4d11c1ce397bc9d4e30d4a26f46e356a5c1e2c620cdfb4cff39ee` ; sources `8ba24834e125b868d03bc7121c4c1e778d10c2277d26623fffd98ca62f816d35` ;
54 outputs `ff0e6cc1e5b0b0b7c3323021f82d38967c45170526555198bce983da7e21e6b0`. Le build signale les gros chunks préexistants ;
il termine avec succès.
La matrice native finale, les exports de ce nouveau build et la plateforme
Windows/NVIDIA ne sont pas exécutés dans cette tranche. R2d, R3/R4 et le
reste de la roadmap restent ouverts ; ce NO-GO clôt seulement l’expérience
de promotion de cette fusion.
