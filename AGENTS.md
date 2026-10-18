# AGENTS.md — Flame Lab

## État du projet

Le studio **Flame Core v2** est l'app par défaut (`index.html`, `src/app/main.tsx`),
après accord utilisateur et fusion de C13. Le legacy est **gelé** sous `legacy.html`
(`src/main.tsx`) ; ses invariants et gates ci-dessous restent valables pour lui.
`core.html` conserve le banc, `next.html` redirige vers `/` en gardant query et hash.
Version proposée : `0.7.0-alpha.1`, **non appliquée** ; version active `0.6.6-alpha.3`.

Les phases suivantes décrivent la livraison historique du legacy :

- Phase 0 — sauvegarde locale sur `wip/etat-2026-10-16`, études R2 gelées sauf nouvelle hypothèse ; priorité au [plan fun et réalisme](docs/PLAN_CODEX_FUN_REALISME_2026_10_16.md).
- Phase 1 — lots 1.1–1.5 livrés ; préférence Économe, transitions, accueil Bois, barre et Simple/Expert vérifiés, accueil courant chronométré depuis l’état prêt et images à +3 s relues, sans mesure de première image.
- Phase 2 — moyenne du volume, [couleurs A/B](docs/journal/PLAN_CODEX_2.3_COEURS_CHAUDS.md), [AgX/halo](docs/journal/PLAN_CODEX_2.4_ADOPTION.md), lumière et braises livrés ; détail conservé en Expert sans promotion, choix utilisateur confirmé ; warp facultatif 2.5 refusé et retiré.
- Phase 3 — hauteurs et cadrages des six recettes/trois scènes retenus, [Bougie](docs/journal/PLAN_CODEX_3.2_CATALOGUE.md) approuvée par l’utilisateur, bibliothèque régénérée ; profils bas Braise/Fumée froide et stock fini Nappe conservés.
- Phase 4 — lots 4.1–4.9 livrés dans leurs portées natives locales : Lance, Allumette, consommation VFX, eau/vapeur, souffle, Boum, son, défis, photo/clip ; audition subjective et annulation du clip au masquage natif de l’onglet restent à qualifier.
- Phase 5 — [baseline défaut/accueil](docs/BASELINE_FUN_REALISME_2026_10_17.md) publiée : garde relative Fluide PASS, p95 absolu hors seuil sous charge ; documentation synthétisée, `0.6.7-alpha.1` proposée sans changer version/gate Windows.

Legacy `0.6.6-alpha.3` ; `Volume3D` alpha par défaut dans `legacy.html`, `Planar2D` v0.3 conservé dans ce dépôt avec les modules partagés. Ne pas reprendre les extractions abandonnées sous `artifacts/split-2026-09-25/Flame-Lab-*`.
État machine : `project-status.json` ; [roadmap active](docs/ROADMAP_ACTIVE.md). Les [états détaillés précédents](docs/history/ETAT_PROJET_AVANT_SYNTHESE_2026_10_17.md) conservent leurs preuves historiques ; ace9/6334 ne désigne plus le runtime produit courant.
L’évolution liquide 2D suit `docs/ROADMAP_FLAME_LAB_2D_2026_09_25.md` et ses oracles CPU `scripts/liquids/reference/`, sans certification GPU par les preuves CPU.
Prochaine gate du legacy, sans blocage du produit Flame Core v2 : `0.6.6-browser-scripted-rigid-motion-campaign-validation`, exécution réelle sur Windows 11/Chrome/Edge/NVIDIA. Couplage causal R6/R7 ouvert. Anciens handoffs non normatifs dans `archive/handoff-v2/`.

## Ordre de lecture

1. `README.md`
2. `project-status.json`
3. `docs/MILESTONE_0_6_ALPHA.md`
4. `docs/RIGID_MOVING_SOLIDS.md`
5. `docs/SHARED_FACE_APERTURE_FIELDS.md`
6. `docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md`
7. `docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md`
8. `docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`
9. `docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`
10. `docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`
11. `docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md`
12. `docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md`
13. `docs/APERTURE_CALIBRATION_AND_CPU_ORACLE.md`
14. `docs/FACE_APERTURE_PRESSURE_PROJECTION.md`
15. `docs/FACE_TRIANGLE_CLIPPING_REFERENCE.md`
16. `docs/SOLID_VOXELIZATION_AND_COLLISIONS.md`
17. `docs/VOLUME3D_RUNTIME.md`
18. `docs/SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md`
19. `docs/SCENE_BUNDLE_FORMAT.md`
20. `docs/CONSERVATIVE_FIELD_MIGRATION.md`
21. `docs/SCENE_HISTORY_AND_ASSET_GC.md`
22. `docs/MULTI_EMITTER_TIMELINE.md`
23. `docs/VOLUME_DOMAIN_AND_METRICS.md`
24. `docs/ROADMAP_ACTIVE.md`
25. `docs/VALIDATION_0_6_ALPHA.md`
26. `THIRD_PARTY_NOTICES.md`

## Invariants du cœur Flame Core v2

- TypeScript strict ; aucun changement de kernel sans son miroir CPU et les tests de `scripts/test-core-sim.mjs` ;
- quatre storage textures au plus par passe compute (limite core WebGPU) ;
- aucun readback GPU → CPU dans la boucle de frame ;
- aucune ressource GPU dans un state React ; un seul renderer/device par page ;
- lifecycle explicite, initialisation annulable et `dispose()` idempotent ;
- tous les effets sont visuels.

## Invariants legacy (applicables à `legacy.html`)

- npm et TypeScript strict ;
- un seul `GPUDevice` par backend actif ;
- aucune ressource de simulation dans React state ;
- aucun readback GPU → CPU par frame ; les snapshots, validations et sweeps sont explicitement déclenchés par l’utilisateur ;
- la validation collision reste explicitement déclenchée par l’utilisateur ; aucune lecture volumique ne doit être ajoutée à la boucle par frame ;
- les flux normaux sont des estimations de l’interface voxelisée et ne doivent jamais être décrits comme des flux cut-cell conservatifs ;
- le mode `geometric-contour` peut alimenter le solveur, mais reste une quadrature huit scanlines et non un clipping polygonal exact ;
- le mode demandé et le mode actif d’aperture doivent rester distincts ; un contour non fiable déclenche un fallback SDF explicite ;
- la référence géométrique indépendante compare la SDF et le champ actif quantifié, sans s’exécuter par frame ;
- les presets Précis/Équilibré/Robuste restent provisoires avant baseline GPU ;
- le clamp reste le mode par défaut ; `redistribute-rhs` (one-ring) et `redistribute-rhs-ownership` (CSR gather) sont opt-in, expérimentaux et réversibles ; le CSR ownership se rebuild uniquement à la révision collision, avec fallback clamp ;
- le miroir CPU du gather GPU doit conserver la parité scatter/gather et la somme globale du RHS pré-normalisé ;
- le diagnostic runtime du RHS doit comparer clamp et redistribution depuis la même `velocityB` pré-projection, sauvegarder/restaurer `pressureA` et détruire son scratch dans un `finally` ;
- les cinq readbacks du diagnostic sont autorisés uniquement sur action utilisateur et ne doivent jamais migrer dans la boucle par frame ;
- le diagnostic de convergence doit calculer une seule divergence, restaurer le même `pressureA` avant chaque budget, retirer la jauge additive pour les comparaisons et restaurer l’état final dans un `finally` ;
- les readbacks du sweep Jacobi sont autorisés uniquement sur action utilisateur ; la recommandation est heuristique et spécifique à l’état capturé ;
- le miroir CPU du diagnostic doit utiliser le RHS brut relu et quantifié en `RGBA16F`, pas une valeur TSL supposée ;
- l’oracle Weighted State Redistribution reste CPU, déclenché par l’utilisateur et distinct du gather GPU à un anneau ;
- toute extension GPU future doit préserver les invariants annoncés, documenter les dispatches et conserver un rollback vers le clamp ;
- la recommandation de calibration reste heuristique, spécifique à une fixture/profil/GPU et doit être marquée obsolète après changement structurel ;
- l’oracle CPU de pression ne doit pas être présenté comme une validation de compilation TSL ou de convergence GPU ;
- la référence polygonale indépendante reste un oracle déclenché par l’utilisateur ; elle ne doit pas être confondue avec la quadrature contour active ;
- lifecycle explicite, y compris pendant une initialisation asynchrone annulée ;
- huit émetteurs maximum, un volume et un accumulateur partagés ;
- une seule résolution atomique d’émission par sous-pas ;
- la timeline avance avec le temps simulé fixe ;
- documents de scène et bundles versionnés, validés avant allocation GPU ;
- les exports `.flame-scene` utilisent le bundle v2 et un SHA-256 par chunk ; le lecteur v1 reste accepté ;
- les checksums, offsets, tailles, champs et références d’assets sont validés avant la première mutation du store ;
- un import ou restore asynchrone ancien ne doit jamais écraser une opération plus récente ;
- `reset`, `stretch` et `conservative` sont trois politiques distinctes ;
- `stretch` reste un nearest-neighbour non conservatif ;
- `conservative` ne conserve que la masse intégrée globale de densité de fumée, pas la quantité de mouvement, l’énergie ni les moments locaux ;
- undo/redo porte sur le document logique et réinitialise les champs GPU ;
- une purge d’assets est toujours précédée d’une analyse et protège scène active, autosave, branches undo/redo et références explicites ;
- la confirmation de purge réanalyse les références et intersecte les orphelins courants avec la liste attendue ;
- duplication d’émetteur ne duplique pas les fichiers d’assets ; renommage conserve un nom non vide ;
- les collisions utilisent trois textures `RGBA8` distinctes de la grille fluide : occupation/SDF/fraction, normales/validité et apertures +X/+Y/+Z/fraction fluide ;
- sa construction est une opération CPU bornée, annulable et exécutée dans un Worker lorsque disponible ;
- un champ marqué `dirty`, `building` ou `error` ne doit jamais rester actif dans le solveur ;
- toute transformation, sélection de modèle, modification du domaine ou réglage structurel pertinent invalide le champ solide ;
- les collisions restent statiques par défaut ; le mode `selected-rigid` autorise un seul émetteur sélectionné à translater ou tourner par warp du champ de référence, tandis qu’un changement d’échelle déclenche une reconstruction ;
- la source collision peut être `all`, `combustible` ou `selected-emitter` ;
- l’extraction géométrique doit rester coopérative, annulable et déterministe ;
- la fermeture morphologique et le filtre de composantes doivent rester optionnels et documenter leurs effets ;
- le cache collision est SHA-256, LRU, session-local et doit retourner des copies immuables ;
- le risque de fuite est heuristique et ne doit jamais être présenté comme une preuve topologique ;
- la distance signée est euclidienne et anisotrope relativement aux sites frontière voxelisés, mais reste approximative vis-à-vis des triangles ;
- la fraction solide alpha reste heuristique en modes SDF/contour ; en mode `geometric-cutcell`, le canal alpha est géométrique mais reste expérimental et non conservatif au sens production ;
- `geometric-cutcell` exige une surface fermée, orientée et manifold et doit repasser à SDF lorsque les contrôles de cohérence échouent ;
- le push-out SDF et la correction normale-aware doivent conserver un fallback sûr lorsque la normale est invalide ;
- les conditions solides sont discrètes et approximatives, sans cut-cells ni vitesse de paroi mobile ;
- Planar2D reste disponible ;
- TSL reste la référence Volume3D jusqu’à la baseline runtime ;
- le port Slang 3D ne commence qu’après parité et diagnostics ;
- provenance tierce et notices mises à jour avec toute adaptation ;
- « arrêt d’émission » ne doit jamais être présenté comme « extinction physique ».

## Procédure de modification

1. exécuter `npm run validate:project` avant et après la modification ;
2. limiter chaque changement à une intention technique ;
3. conserver un rollback clair pour les modifications GPU ;
4. mettre à jour les schemas et migrations lors de toute modification sérialisée ;
5. ajouter un test de corruption à toute évolution du bundle ;
6. ajouter un test de masse à toute évolution du remapping conservatif ;
7. ajouter un cas géométrique et une borne de coût à toute évolution de la voxelisation ;
8. protéger les références d’assets de toute nouvelle branche historique ou cache persistant ;
9. documenter les tests réellement exécutés et ceux non exécutés ;
10. ne pas inventer de résultat de build, navigateur, performance ou validation physique ;
11. régénérer `MANIFEST.sha256` avant un paquet livrable.

## Conditions d’arrêt

Rapporter le blocage plutôt que contourner silencieusement en cas de :

- API absente de la version Three.js pinée ;
- erreur shader ou pipeline non reproductible ;
- perte de device ou fuite GPU reproductible ;
- bundle non versionné, checksum ambigu ou migration non déterministe ;
- purge pouvant supprimer un asset encore référencé ;
- correction de masse qui produit des valeurs non finies ou négatives ;
- voxelisation dépassant les limites de triangles, de voxels ou de tests candidats ;
- champ solide obsolète impossible à désactiver avant reconstruction ;
- changement de licence ou provenance incertaine ;
- besoin de mélanger baseline navigateur, collisions mobiles, chimie et port Slang 3D dans une seule tranche.

## Tranche active 0.6.6-alpha.3 — obstacle rigide sélectionné

Le mode mobile actif est limité à `collisionMotionMode = selected-rigid` et `collisionSourceMode = selected-emitter`.

Invariants supplémentaires :

- conserver `reference-field-rigid-warp-moving-wall-v1` et `warped-sdf-face-fraction-v1` comme identifiants versionnés ;
- ne jamais revoxeliser à chaque frame ;
- ne jamais lire le volume à chaque frame ;
- appliquer la condition de frontière relativement à `u_wall = v + omega × (x-c)` ;
- refuser ou reconstruire après une échelle non uniforme ou modifiée ;
- ne pas présenter cette tranche comme plusieurs solides mobiles, cut-cell mobile exacte ou couplage bidirectionnel ;
- exécuter `npm run rigid-motion:check` et `npm run rigid-motion:behavior` après toute modification liée aux collisions mobiles.

## Tranche active `0.6.6-alpha.3` — campagne scriptée

- préserver `smooth-out-and-back-rigid-trajectory-v1` et `scripted-relative-wall-trajectory-campaign-v1` ;
- la trajectoire doit rester indexée par le temps simulé ;
- les readbacks sont permis uniquement aux phases explicites ;
- la campagne doit restaurer la scène et les champs disponibles ;
- la prochaine gate est `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## Development servers

- Always use Portly (`portly ...`) to start, stop, restart, inspect, or keep local development servers running.
- Start with `portly status --json`. Reuse a healthy managed server; if an in-scope server is running outside Portly, register it and use `portly take-over <project/server> --json`.
- Never launch persistent development servers directly, in the background, or through another supervisor.
