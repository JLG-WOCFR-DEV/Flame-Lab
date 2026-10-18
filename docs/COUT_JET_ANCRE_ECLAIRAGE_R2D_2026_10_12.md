# Coût du jet ancré et contexte lumineux — R2d, 12 octobre 2026

**Promotion NO-GO, défaut désactivé.** Quatre cas, 40 fenêtres et **4 840 frames
Three réelles** sont reçus et recalculés indépendamment sur a188. Le jet a une
ancre et la correction du contexte vide est active. Safe reste trop dispersé ;
Équilibré sans les autres lampes dépasse la borne. Équilibré avec le décor
passe uniquement ce contexte local. Aucun gain de vitesse ou coût natif complet
n’est déduit.

## Protocole

Chrome 154 visible, Apple Metal 3 non fallback, canvas 1280×640 DPR 1,
Safe/Équilibré à budgets demandés 40/0,42 et 56/0,7. Recette Jet animé réelle,
360 pas (3 s) avant mesure ; contrôles demandés et actifs conservés :
fireIntensity 26, glowSpread 3,5, keyLightIntensity 65, pointLightIntensity 3,2,
exposure 1,25. Le gain du cache reste 0,05.

Deux contextes : scène de runtime conservée, puis autres lampes masquées.
Safe a deux lampes de volume off (clé 65 et point nul) / trois on dans le
premier contexte, zéro / une dans le second. Équilibré garde sa lampe
d’émetteur volumétrique : trois / trois, puis une / une. La lampe on est
le clone du cache : le booléen `emitter` des journaux identifie le membre
de l’ensemble original, sans nier l’ancre du clone. « Autres lampes masquées »
ne signifie donc pas zéro lampe analytique en Équilibré.

Chaque cas alterne off/on et on/off sur cinq rounds, 121 frames par fenêtre.
Chauffe initiale de 12 frames par mode exclue ; horloge de rendu remise au
même départ, avancée de 2/120 s par frame. **Aucun pas de simulation encodé** :
les trois champs velocityA/dyeA/flameA niveau 0 sont exacts avant/après.
Le temps, les uniformes temporels, la graine et les visibilités sont rendus
à la fin du cas disposable ; aucun checkpoint portable n’est qualifié.

Des passes marqueurs non vides sur la même queue encadrent mise à jour du cache
et renderer complet. Lecture des timestamps aux fins des segments explicites
(maximum 60 frames), cache aux fins de fenêtres ; pas de readback par frame.
Le span exclut le travail des marqueurs mais inclut les gaps de soumission,
avec éventuel travail CPU entre soumissions. Pas un temps actif GPU pur ou
un FPS de l’application avec solveur. Les timings Three groupés restent
diagnostiques, exclus du gate. Les pool compute sont résolus en fin de fenêtre :
244 queries on, zéro off, 242 dispatches de cache mesurés par fenêtre on.

## Relecture et décisions

| Profil / contexte | Ratio médian on/off | CV off / on | Décision |
| --- | ---: | ---: | --- |
| safe / runtime | 1,052 | 0,230 / 0,145 | no-go |
| safe / non-emitter-lights-hidden | 1,043 | 0,471 / 0,229 | no-go |
| balanced / runtime | 0,980 | 0,053 / 0,032 | admissible |
| balanced / non-emitter-lights-hidden | 1,116 | 0,095 / 0,018 | no-go |

Bornes inchangées : ratio médian et chaque paire ≤1,10, CV ≤0,20 ; Safe
cadence du banc ≥55 FPS et p95 ≤20 ms. Safe donne 59,88 FPS / p95 18,2–18,3 ms,
mais certaines paires montent à 1,677/1,462 et 5,580 ; la dispersion interdit
une estimation stable du surcoût. Le ratio médian seul ne suffit pas.
Équilibré/décor a toutes ses paires sous 1,10 ; cela ne prouve pas un gain.
Équilibré/masqué a médiane 1,116 et plusieurs paires au-dessus de 1,10.

Le lecteur indépendant vérifie les 4 840 spans depuis les BigUint64 reçus,
leur positivité et les frames distinctes/calls, recalcule moyennes/ratios/CV/
percentiles/cadence, contrôle les budgets, champs, ordre alterné et la libération
des marqueurs. Comptes de mémoire renderer avant/après identiques, quatre
caches libérés et quatre devices détruits ; pas de VRAM pilote ou preuve
exhaustive de fuite. Les 120 warnings sont gardés, non segmentés par activation :
aucune absence de nouveaux warnings n’est certifiée. Aucune erreur page/GPU.

- `tmp_9d0b0ca4`, exit 2 attendu du gate NO-GO, rapport reçu sans erreur.
  Le job attendait le `tmp_25aa4332` natif terminal/PASS : aucune concurrence
  GPU avec la matrice. Un message LSOpen -1712 est conservé dans le journal ;
  l’attente s’est néanmoins conclue avec exit 0 et le coût a démarré sans restart.
- `tmp_362d7f34`, lecteur indépendant puis validate:project/provenance, exit 0.

- `output/playwright/anchored-light-cost-2026-10-12/held-r1/report.json` : `8745574288e02063cc8145229c6b4d765f14513613269ff4c45ec4499d285225`.
- `output/playwright/anchored-light-cost-2026-10-12/held-r1/review.json` : `d64b0ac40ab1ef9e462c4e41c89295a422ebde90bdd36668bb2b3171c0f41d2a`.
- Orchestrateur exécuté : `fc2d1401d476fb23b7c4151f84fda2488c85c6ea0ce9c25f1b44103e837e35f1`.
- Lecteur exécuté : `751216f7fb83a821820ee5dd1e5b741731f5dcc966b07e16203c67576b91b176`.

## Portée et suite

Les scripts et les sept modules nommés dans le fingerprint seront archivés
avec ces données. Ce fingerprint ne revendique pas toute la fermeture
transitive des modules JavaScript de fixture.
Développement uniquement, aucun renderer natif attesté pour ce coût. La
[matrice R0b db3b/a188](./BASELINE_ROADMAP_2026_10_12.md) porte sur le défaut,
avec prototype false, et reste distincte. La [preuve RGB et receveurs](./JET_ANCRE_ECLAIRAGE_R2D_2026_10_11.md)
a montré un faible apport de surface ; ces chronos ne la transforment pas
en qualification visuelle ou radiométrique.

R2d garde l’exécution avec simulation/native, les exports/restauration du cache,
les cinq profils, les autres scènes et le positionnement par le champ ouverts.
Ce bench ne les remplace pas. Pas de nouvelle option UI ni de promotion du
prototype. R0c et le mandat R0–R7 restent ouverts ; le runtime a188 est inchangé.

Après consolidation : `tmp_0cd4cfa5`, validate:project et provenance, exit 0,
terminé le 11 octobre à 23:16:21 UTC. Runtime et build db3b/a188 inchangés.

Archive : `artifacts/native-baseline-2026-10-12/evidence-qualified-r1`,
130 fichiers hors index, dont les 97 JSON natifs et les deux rapports coût.
Elle référence les 357 sources a188 gelées dans `source-proof-r2` ; leur
fingerprint et les 763 hashes de cette archive de référence ont été revérifiés.
Index SHA-256 `13a8ac4b13853e34d36d03af785bbfff03adb9c5b64b035edc4c6f395d2403a6`,
job `tmp_a19a3959`, exit 0. Aucun paquet autonome ; copies document/statut
avant ajout du présent pointeur. Les données/protocoles archivés restent immuables.
