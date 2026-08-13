# Decision log — Flame Lab

## ADR-001 — React ne contient pas l’état des champs GPU

**Décision :** React gère contrôles et lifecycle ; les champs restent dans des ressources GPU détenues par un moteur impératif.

**Raison :** éviter re-renders, copies, synchronisations et couplage UI/solveur.

---

## ADR-002 — Un seul GPUDevice pour l’interopération

**Décision :** toute texture partagée entre compute custom et Three.js appartient au même `GPUDevice`.

**Raison :** les ressources WebGPU ne sont pas transférables entre devices.

**Statut :** architecture codée en v0.3, runtime réel à valider.

---

## ADR-003 — Pas de readback dans la boucle normale

**Décision :** CFL, simulation et composition restent GPU-resident.

**Exception :** readback périodique explicite en mode diagnostic scientifique, jamais par frame par défaut.

---

## ADR-004 — Slang au build, pas dans le navigateur

**Décision :** `.slang` canonique, génération WGSL hors ligne, artefacts versionnés.

**Raison :** reproductibilité, taille du compilateur et CI.

---

## ADR-005 — TSL pour le rendu Three.js

**Décision :** TSL est l’outil principal pour `VolumeNodeMaterial`, post-traitement et composition Three.js.

**Raison :** intégration native au renderer et au graphe de rendu.

---

## ADR-006 — Le solveur 2D v0.3 est conservé

**Décision :** il devient le backend `Planar2D`.

**Raison :** valeur pédagogique/research, diagnostics, faibles GPU et base low-Mach future.

---

## ADR-007 — Le backend 3D commence par l’exemple Three.js r185

**Décision :** intégrer d’abord l’upstream en TSL, puis modulariser.

**Raison :** il couvre déjà le résultat visuel théière/flamme/fumée et réduit fortement le délai.

---

## ADR-008 — Pas de port Slang 3D avant parité

**Décision :** le port Slang est un spike séparé.

**Raison :** le risque principal est l’interop 3D/Three.js, pas l’écriture des équations.

---

## ADR-009 — Pas de migration R3F pendant la reprise

**Décision :** conserver React + Three.js impératif jusqu’à stabilisation des moteurs.

**Raison :** réduire les variables de lifecycle et d’initialisation WebGPU.

---

## ADR-010 — Licences permissives seulement pour l’intégration directe

**Décision :** MIT/BSD compatibles avec notice ; AGPL/GPL étudiées mais non copiées sans choix explicite.

**Raison :** prévenir une obligation de licence involontaire.

---

## ADR-011 — Deux tracks : VFX 3D et low-Mach 2D

**Décision :** avancer sur la parité visuelle 3D sans abandonner la voie scientifique 2D.

**Raison :** répondre vite au besoin visuel tout en préservant la trajectoire physique.

---

## ADR-012 — Vocabulaire d’extinction précis

**Décision :** température d’émetteur à zéro = arrêt d’émission ; extinction physique réservée à un modèle fuel/O₂/refroidissement/eau.

**Raison :** éviter une affirmation physique fausse.

---

## ADR-013 — npm comme gestionnaire de paquets

**Décision :** npm est la référence du projet.

**Raison :** préférence utilisateur explicite et réduction des variations de lockfile/outillage.

---

## ADR-014 — Parité avant abstraction

**Décision :** le premier port 3D conserve la structure/paramétrage upstream ; la modularisation est un PR séparé.

**Raison :** isoler les régressions d’intégration des régressions de refactor.

---

## ADR-015 — Émetteur pondéré par aire

**Décision :** le moteur générique n’utilise pas le nombre brut de sommets comme mesure de débit.

**Raison :** indépendance à la tessellation et contrôle physiquement plus cohérent.

---

## ADR-016 — Source Three.js verrouillée par commit et Git blob

**Décision :** le tag r185, le commit exact, le blob de l’exemple et le blob de licence sont stockés dans `source.lock.json`; le fetch est vérifié et atomique.

**Raison :** empêcher une copie mutable ou impossible à auditer.

---

## ADR-017 — UI workbench viewport-first

**Décision :** après la baseline, l’UI cible utilise Base UI + StyleX, dark/light, accent jaune pastel, navigation par catégories, inspecteur contextuel et tiroir inférieur. Pas de Dockview ni gradients décoratifs.

**Raison :** cohérence avec un outil créatif technique, densité contrôlée et préférence produit.

---

## ADR-018 — Niveaux de preuve distincts

**Décision :** statique, build, création GPU, numérique, visuel et physique sont rapportés séparément.

**Raison :** empêcher qu’un contrôle structurel soit présenté comme exécution WebGPU ou validation scientifique.

---

## ADR-019 — Presets versionnés et migrés

**Décision :** tout preset public comporte un `schemaVersion`; une modification de structure passe par une migration pure.

**Raison :** préserver les projets utilisateur et la reproductibilité des captures.

---

## ADR-020 — Qualité adaptative désactivée pendant les références

**Décision :** l’adaptation dynamique peut exister en produit, mais elle est figée lors des captures, benchmarks et validations.

**Raison :** garantir un contexte comparable.

---

## ADR-021 — Les ressources acquises tardivement restent destructibles

**Décision :** l’initialisation asynchrone utilise une génération annulable et un resource scope dont `add()` détruit immédiatement une ressource si le scope est déjà fermé.

**Raison :** une simple garde `disposed` peut laisser échapper une ressource acquise après le premier cleanup, notamment sous React Strict Mode.

**Statut :** spécifié ; à implémenter uniquement après reproduction pendant PR-000.

---

## ADR-022 — Temps demandé et temps effectif sont deux métriques différentes

**Décision :** le scheduler expose séparément wall time, temps de simulation demandé, temps effectif après CFL et temps abandonné.

**Raison :** le clamp CFL GPU peut ralentir l’intégration sans que le compteur CPU actuel le reflète.

**Statut :** spécifié ; instrumentation future.

---

## ADR-023 — Le graphe de PR est machine-readable

**Décision :** `copilot-tasks.json` est la source structurée pour la tâche courante, les dépendances, les critères d’acceptation et les exclusions. `docs/PR_SEQUENCE.md` reste la narration humaine.

**Raison :** empêcher un agent de commencer une tâche bloquée ou de mélanger plusieurs jalons.

**Statut :** implémenté dans le handoff ; validé par `npm run tasks:check`.

---

## ADR-024 — La mémoire est budgétée avant allocation volumétrique

**Décision :** chaque profil Volume3D publie une empreinte brute, un facteur de sécurité et une stratégie de repli avant tentative d’allocation.

**Raison :** la référence 100 × 100 × 200 représente déjà plus de 120 MiB de textures brutes selon le packing initial ; les coûts de rendu s’ajoutent.

**Statut :** estimateur et budget ajoutés ; mesures driver réelles à faire.
