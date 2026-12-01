# AGENTS.md — Flame Lab

## État du projet

Flame Core v2 est l’unique produit : studio `index.html` (`src/app/main.tsx`),
banc `core.html`, alias `next.html` conservant query et hash, app Electron.
La flamme 2D Planar2D du legacy est restaurée telle quelle dans `flamme2d.html`
(`src/planar2d/`, lot C60) ; elle ne partage ni code ni device avec le cœur.
Version active : **0.7.0-alpha.1**. Tous les effets sont **visuels**.
Le moteur par défaut est TSL. Le portage Rust/wasm (`?engine=wasm`) est **gelé**
depuis le 25 novembre 2026 : il doit continuer à se construire et `rust:check`
à passer, mais aucun lot n'a plus à tenir sa parité ni à repasser sa porte.
Le legacy est consultable au tag [legacy-final](https://github.com/JLG-WOCFR-DEV/Flame-Lab/tree/legacy-final).
Il ne fait plus partie des sources, builds ni gates actives (lot C34).
Les preuves et leurs limites restent dans `docs/refonte/journal/` ; les mesures
historiques sur le Mac M4 partagé ne qualifient pas d’autres matériels.
État machine : `project-status.json`. Ne jamais pousser ou créer un tag sans demande.

## Ordre de lecture

1. `README.md`, `START_HERE.md`, `project-status.json`.
2. `docs/refonte/BILAN_ET_REFONTE_2026_10_17.md` et `docs/refonte/CODEX_BRIEFS.md`.
3. `src/core/` en entier, puis les fichiers du lot.
4. `docs/README.md`, le journal du lot et `THIRD_PARTY_NOTICES.md`.

## Invariants du cœur

- TypeScript strict ; aucun changement de kernel sans son miroir CPU et les tests de `scripts/test-core-sim.mjs`.
- Quatre storage textures au plus par passe compute (limite core WebGPU).
- Aucun readback GPU → CPU dans la boucle de frame.
- Aucune ressource GPU dans un state React ; un seul renderer/device par page.
- Lifecycle explicite, initialisation annulable et `dispose()` idempotent.
- Document de scène v1 validé avant allocation GPU ; une réponse asynchrone ancienne ne remplace jamais une opération récente.
- Obstacles statiques bornés et annulables dans un Worker ; aucune voxelisation par frame.
- Tous les effets sont visuels ; un arrêt d’émission ne constitue pas une validation physique.
- Le cœur, le studio et Electron ne changent que dans le périmètre explicitement autorisé par le lot.

## Procédure de modification

1. Exécuter `npm run validate:project` avant et après ; noter les résultats réels.
2. Une intention technique par changement et commit local, message en français à l’impératif.
3. Garder un rollback clair pour les modifications GPU et leurs miroirs CPU.
4. Adapter schémas, migrations et tests de corruption pour toute modification sérialisée.
5. Toute évolution des obstacles conserve les cas géométriques et bornes de coût.
6. Exécuter `core:check`, `app:check`, `typecheck`, `build`, `desktop:check` et `docs:check` selon le lot.
7. `scope:check` vérifie la fermeture des entrées, des scripts npm et des ressources publiques ; régénérer sa liste avec `node scripts/check-v2-scope.mjs --write` si elle change légitimement.
8. Ne jamais inventer de build, mesure, capture ou qualification GPU. Distinguer tests CPU, navigateur, Electron natif et paquet.
9. Régénérer `MANIFEST.sha256` (`npm run integrity:write`), puis `npm run integrity:check` avant livraison.
10. Tout lot qui change l’image d’une recette C37 doit rejouer `npm run recipes:check` sur GPU. Pour une évolution voulue qui sort des tolérances, mettre à jour le cadrage si nécessaire, renouveler la recette avec `npm run recipes:baseline -- --recipes <id>`, puis rejouer le contrôle complet.

## Conditions d’arrêt

Rapporter le blocage : API absente de Three.js épinglé ; erreur shader/pipeline
non reproductible ; perte de device ou fuite GPU reproductible ; document non
versionné ou migration non déterministe ; valeurs non finies ; dépassement des
bornes obstacles ; champ obsolète impossible à désactiver ; licence/provenance
incertaine ; fichier requis hors du périmètre autorisé.

## Serveurs de développement

- Toujours utiliser Portly pour démarrer, arrêter, redémarrer ou inspecter un serveur persistant.
- Commencer par `portly status --json` ; réutiliser un serveur sain du même worktree. Enregistrer et reprendre un serveur existant en périmètre avec `portly take-over` si nécessaire.
- Worktree : serveur dédié sur un port libre ≥ 5200 ; ne jamais toucher à `Flame Lab Volume` (5199) de la copie principale.
- Cache Vite dédié `node_modules/.vite-<lot>` via l’API `createServer({ cacheDir: … })` ; `node_modules` peut être partagé. Isoler localement l’installation avant un changement de dépendances.
- Arrêter son serveur Portly avant de rendre la main. Aucun serveur lancé directement ou en arrière-plan.
- `artifacts/` et `output/` sont ignorés et peuvent être des liens partagés ; les preuves absentes sont signalées par `docs:check`.
- Mesurer dans un onglet visible ; les premiers pipelines peuvent demander 3 à 6 s. Le banc expose `window.__FLAME_CORE__`.
