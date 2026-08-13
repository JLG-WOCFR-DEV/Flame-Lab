# Prompt initial prêt à coller dans GitHub Copilot Agent

```text
Tu reprends le dépôt Flame Lab au statut pre-baseline.

Lis entièrement, dans cet ordre :
1. START_HERE.md
2. handoff.json
3. copilot-tasks.json, uniquement PR-000
4. docs/EXECUTIVE_DECISIONS.md
5. docs/STATIC_CODE_AUDIT.md
6. docs/BASELINE_RUNBOOK.md
7. docs/BASELINE_FIX_POLICY.md
8. docs/PR_SEQUENCE.md, uniquement PR-000
9. docs/AGENT_EXECUTION_PROTOCOL.md
10. HANDOFF_COPILOT.md
11. .github/copilot-instructions.md
12. VALIDATION.md
13. docs/TEST_MATRIX.md
14. docs/REPOSITORY_MAP.md

Ne modifie aucun fichier de src/, shaders/, package.json ou vite.config.ts avant
d’avoir exécuté les contrôles sans dépendances et consigné leur résultat.

Mission unique : PR-000 Baseline v0.3.

Phase 0 :
- affiche node --version et npm --version ;
- exécute npm run baseline:collect ;
- exécute npm run validate:handoff ;
- exécute npm run memory:estimate ;
- exécute npm run integrity:check ;
- rapporte les sorties exactes.

Phase 1 :
- exécute npm install afin de générer un package-lock.json réel ;
- inspecte le lockfile et npm ls --depth=0 ;
- n’accepte pas de changement silencieux de package.json ;
- ensuite, utilise npm ci pour toute reproduction propre.

Phase 2 :
- exécute npm run typecheck ;
- exécute npm run build et npm run preview ;
- si slangc est disponible, exécute npm run shader:build puis vérifie que les
  artefacts WGSL restent reproductibles ;
- si une étape est impossible, marque BLOCKED avec la raison. Ne la marque pas PASS.

Phase 3 :
- teste l’application sur un navigateur WebGPU réel ;
- vérifie les trois presets, les dix diagnostics, les quatre obstacles, pause,
  reset ×20, resize ×20, CFL élevé/faible et une session de cinq minutes ;
- consigne GPU, pilote, OS, navigateur, canvas, DPR et erreurs WebGPU ;
- ne qualifie pas une mesure CPU de temps GPU.

Crée docs/BASELINE_REPORT.md depuis docs/BASELINE_REPORT_TEMPLATE.md. Le rapport
sépare PASS, FAIL, BLOCKED, SKIPPED et NOT_READY. Inclue tous les tests non
exécutés, les correctifs minimaux et une conclusion GO/NO-GO/CONDITIONAL GO.

Contraintes :
- npm uniquement ;
- un seul GPUDevice pour les ressources partagées ;
- aucun readback GPU→CPU par frame ;
- aucun champ GPU dans React state ;
- préserver Planar2D v0.3 ;
- pas de React Three Fiber ;
- pas de backend Volume3D avant conclusion de baseline ;
- pas de port Slang 3D ;
- pas de code tiers sans provenance/licence ;
- arrêt de température = arrêt d’émission, pas extinction physique ;
- aucun refactor opportuniste.

Avant d’appliquer un correctif, classe-le selon `docs/BASELINE_FIX_POLICY.md`, reproduis l’échec, explique la cause et propose
le plus petit changement. Traite en priorité la course lifecycle `AUD-001` si elle est reproduite sous Strict Mode. Termine par un résumé des fichiers modifiés, commandes
exécutées, preuves et risques encore ouverts.
```

Des prompts bornés pour les PR suivantes sont disponibles dans [`docs/COPILOT_TASK_PROMPTS.md`](./docs/COPILOT_TASK_PROMPTS.md).
