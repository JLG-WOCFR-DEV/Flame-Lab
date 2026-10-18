# Lot 5.1 — Disque de source masqué dès sa création — 17 octobre 2026

- La première baseline compilée a montré un disque blanc opaque sous la nouvelle flamme ; son résultat technique PASS ne valait pas accord visuel. Refus conservé dans `5.1/native/visual-review.json`.
- Reproduction native rouge : `5.1/source-disk/red/report.json`, opacité 1 et écritures couleur/profondeur actives malgré les contrôles ; Portly `tmp_42efa2e5`, code 1.
- La création synchronise désormais la présentation après le repack ; aucune allocation ou lecture GPU ajoutée, aucun changement de shader, géométrie, source ou simulation. Le disque reste sélectionnable, opacité 0, écritures couleur/profondeur désactivées.
- Source corrigée `191b50ccf1bc0f15e80fcd7db44748e55d36d877f6351bfd4aa8129e158bd874` ; rapports `artifacts/plan-codex-2026-10-16/5.1/source-disk/{green,sources,native,legacy}/report.json` PASS, sources avant/après identiques.
- Trois qualités × trois scènes précédentes, undo/redo et trois imports ; quatre Sources/sept effets et réimports ; six paires A/A historiques exactes. Le témoin rouge contrôle directement les matériaux réels.
- Fenêtre fixe 40 pas/0,42, 10,016 s : 59,88 fps médians, p95 34,1 ms, moyenne 20,55 ms sur machine partagée ; hors seuil, conservée sans prétendre isoler le coût de cette synchronisation ponctuelle.
- Validation projet, TypeScript, build Vite et React Doctor sans diagnostic, puis parcours natifs : Portly `tmp_e2c04af8`, 369 s/code 0. Baseline de production en Auto mesurée séparément, sans retaguer les preuves AgX antérieures.
- Comparaison compilée sous charge : moyennes Fluide +0,164 %/−0,038 % face au build précédent ; garde relative du plan PASS, p95 absolu toujours hors seuil. Voir la [baseline finale](../BASELINE_FUN_REALISME_2026_10_17.md).
- Rollback : retirer l’appel de présentation ajouté dans `volumeEmitterSceneOps.ts` ; commit précédent `23e1fdc`. Anciennes scènes et formats inchangés.
