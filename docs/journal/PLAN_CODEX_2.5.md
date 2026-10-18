# Lot 2.5 — Déplacement visuel réduit — 16 octobre 2026 — NO-GO
- Une seule hypothèse, autorisée par le plan : coefficient de déplacement de vitesse 0,15 → 0,08 en échantillonnage Fluide, via un uniforme temporaire ; autres profils, champs, palette et pas de rendu inchangés.
- Chrome natif, 1280×900/DPR1, A/B/C à champs figés : six A/A historiques à 0,15 exacts, six A/A à 0,08 exacts et six retours aux hashes historiques exacts ; aucune erreur shader/device.
- Temps des bundles conservés : A 3,083/6,267 s ; B 3,533/6,067 s ; C Torche 3,200/6,317 s. Aucun état artificiellement réétiqueté à 3/6 s exacts.
- Trois planches avant/après relues : quelques stries atténuées sur C, corps aussi plus lisse ; A sans gain net de silhouette/cœur et B plus diffus. Critère de gain sur deux scènes non acquis ; NO-GO de promotion.
- Deux foyers neufs, fenêtres de 10 s distinctes des captures : 59,9 fps médians, p95 18,5 → 18,4 ms, moyenne 16,681 → 16,678 ms ; machine partagée, pas de gain causal de coût déduit.
- Prototype entièrement retiré après cette comparaison ; les trois fichiers runtime sont identiques au commit `74dc55e`. Aucun réglage, défaut, recette ou format ajouté. Pas de nouvelle itération de cette hypothèse.
- Patch, scripts au retrait, douze PNG, six paires A/A neutres, rapports et trois planches conservés sous `artifacts/plan-codex-2026-10-16/2.5/` ; décision dans `decision.json`.
- TypeScript prototype/après retrait PASS ; avant : validation finale 2.7 PASS. `validate:project` après retrait PASS, Portly `tmp_6dc56be0`, 196 s/code 0. Forme/grain/couleur restent ouverts ; la suite porte sur l’échelle et le cadrage, sans prétendre résoudre ces défauts.
