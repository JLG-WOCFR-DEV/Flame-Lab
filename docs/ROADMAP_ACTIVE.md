# Roadmap active — Flame Lab

Version active : **`0.6.6-alpha.3`**.

Stabilisation et publication de l'alpha :
[roadmap IA / effort du 13 septembre 2026](./ROADMAP_RELEASE_IA_2026_09_13.md).
Elle conserve la gate Windows/NVIDIA normative ci-dessous.

## UX / UI / rendu (propositions)

Bilan produit et cible « meilleur workbench navigateur » :
[`docs/ROADMAP_PRODUCT.md`](./ROADMAP_PRODUCT.md).

Roadmap dédiée (transport unifié, désencombrement, look vs simu, caméra) :
[`docs/ROADMAP_UX_RENDER.md`](./ROADMAP_UX_RENDER.md).  
Ne se mélange pas aux gates physiques Windows/NVIDIA.

Roadmap matières interactives et réalisme réglable :
[`docs/ROADMAP_INTERACTIVE_MATERIALS.md`](./ROADMAP_INTERACTIVE_MATERIALS.md).
F3 et le premier châssis UX Visuel sont livrés : strokes bornés, raycast CPU,
palette accessible et pont source entière. V0 livre le transport fixe de huit
capsules dans une ressource Three paresseuse, désactivée par défaut et sans
dispatch au repos. V1 lit désormais ces capsules dans une variante paresseuse
du resolve : chaleur, refroidissement et combustible VFX locaux, sans causalité
physique. La QA Electron/Metal compile et exécute ce chemin ; V2 (particules)
ajoute maintenant un pool fixe de 512 sprites instanciés pour jet/gouttes,
étincelles et braises, avec un draw maximum et zéro draw à vide. V3 préchauffe
les pipelines au choix de l’outil. Sa campagne Safe 5× historique (HUD ~2 Hz,
build non attesté) rapporte 250/250 gestes, 59,95 FPS p50 et 18,50 ms de p95
échantillonné ; RV6 a d’abord produit un **NO-GO** exact-raf au repos après
rafale, puis V3 Safe 5× a été recertifié sur `a98b50ef46c4e184…`. UX4 est également livré : l’overlay **Scène** conserve l’ajout
direct de flamme et regroupe les autres sources dans **+ Objet**.
F5b et UX5 sont livrés sans nouvelle physique : le document logique v3
persiste une matière auteur bornée par émetteur et l’inspecteur sépare
**Matière** de **Source VFX**. RV4 et RV5 ont corrigé la migration v1/v2 et
l’invariant Non combustible.
Les moteurs Matériau/Réactif restent absents et soumis aux gates physiques.

La baseline pré-V0 GPU dispose de résultats historiques : huit scénarios × Safe/Balanced × cinq
runs visibles de 20 s, soit 80 fenêtres sous l’empreinte `da1a35382cdb1583`.
L’agrégateur v1 rapporte `pass`, mais la méthode ne certifie ni les queues de
frametime ni l’identité du build exécuté. Balanced reste `measure-only`, sans
SLA implicite. Ces nombres Apple Metal ne remplacent pas la gate Windows.

### Priorité issue de la review du 2026-09-05

[`CODE_REVIEW_2026_09_05.md`](./CODE_REVIEW_2026_09_05.md) décrit cinq constats
reproduits : sources/build désynchronisés, p95/p99 de frames sous-échantillonnés,
agrégation V3 susceptible de faux succès, migration v1/v2 interprétant les
champs matière futurs, overrides incompatibles avec Non combustible.

La phase **RV1–RV7** de la roadmap d’interactions est close le 2026-09-05 :
provenance → métriques → agrégation → contrats matière → recampagne →
documentation. F1 n’a recertifié que le stationnaire Safe. V3 Safe 5× a
d’abord été un NO-GO RV6, puis a été recertifié après le cap de rattrapage.
Le découpage a inclus Terra, Luna, Sol et Astra. Aucun de ces
correctifs n’exige Windows. La voie Matériau macOS statique est une
proposition N0, pas un amendement adopté : **la prochaine gate normative
ci-dessous est inchangée**.

**RV1–RV7 livrés (2026-09-05).** Safe stationnaire 5× recertifié avec
`exact-raf-intervals-v1` sur `05c194bfb7737eca…` (p95 17,60 ms). V3 Safe 5×
a d’abord échoué au repos après rafale (RV6), puis **passe** sur
`a98b50ef46c4e184…` (burst et idle-after p95 17,5 ms) après le cap à 2
sous-pas hors vsync. Seuils inchangés. Matrice 8×2 non exécutée. Voir
[HANDOFF_GROK.md](./HANDOFF_GROK.md).
Ces nombres Apple Metal ne remplacent pas la gate Windows.

## État macOS local (figé, non multi-plateforme)

| Rôle produit | Qualité | Campagne | Seuils |
|---|---|---|---|
| **Interactif / agent** | Safe | lite v2 | `quality-aware-safe-perf-headroom-macos-metal-v1` |
| **Validation paroi** | Balanced | lite v2 | `calibrated-relative-wall-thresholds-macos-metal-v1` |

- Baseline locale : `npm run rigid-motion-campaign:baseline -- --url http://127.0.0.1:4180`
- Pointeur : `validation-artifacts/LATEST_MACOS_BASELINE.json`
- Runbook : [`docs/RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md`](./RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md)
- Tracking offline : `npm run rigid-motion-campaign:tracking -- <dir>`
- **Ne remplace pas** la gate Windows 11 / NVIDIA ci-dessous.

### Prochaines étapes (sans Win)

1. ~~Conserver Safe comme défaut interactif~~ (fait).
2. ~~Tracking Safe combined~~ → `npm run rigid-motion-campaign:tracking`.
3. ~~Diagnostics WebGPU user-triggered (pressure / small-cell RHS)~~  
   → `npm run volume-diagnostics:browser` (macOS Safe+Balanced smoke exécuté).
4. ~~Warmup diagnostics + fixture aggressive~~ (impulse pure-write operator-consistent ;
   smoke refuse un RHS trivial ; plus d’overwrite boost post-raw).
5. ~~Extension rigid cache/rebuild~~ (`getCollisionCacheStatus`,
   `rebuildCollisionForRigidReference`, signature rigid-ref-scale sans pose).
6. ~~Matrice Safe/Balanced/Reference × 4 apertures~~  
   → `validation-artifacts/macos-m4-volume-diagnostics-matrix-20260804b`
   (`setFaceApertureMode` ; contour/cutcell → fallback SDF sur théière).
7. ~~Coûts dispatch / readback diagnostics~~  
   → instrument seed/readback/dispatch + `npm run volume-diagnostics:cost` ;
   smoke `macos-m4-volume-diagnostics-cost-20260804c` (Safe/Balanced/Reference SDF).
8. ~~Clamp vs gather GPU vs oracle WSR~~  
   → `npm run small-cell-tri-compare:browser` ;
   smoke `macos-m4-small-cell-tri-compare-20260804d` (oracle **fluid-resampled** non vacuous ;
   collision reste vacuous ; Balanced GPU=oracle=495 small cells).
9. ~~Oracle WSR sur grille fluide resamplée~~ (`grid: 'fluid-resampled'`) ;
   agent debug snapshot v2 (`lastDiagnostics`, hints collision/aperture/RHS).
10. **Pas** multi-émetteurs rigides dans cette tranche (toujours un seul selected-rigid).
11. ~~Soak campagne lite~~ → `npm run rigid-motion-campaign:soak`
    (`macos-m4-soak-safe-lite-20260804`, 9 runs, worst=conditional-go, no device lost) ;
    `getRuntimeHealth()` entre campagnes.
12. ~~Doc test distant Windows via Tailscale~~ (WebGPU = client ; HTTPS ou
    localhost requis ; `preview:lan` + `getRuntimeHealth().page/adapter`).
13. ~~Handoff Windows/NVIDIA~~ → [`docs/WINDOWS_NVIDIA_GATE_HANDOFF.md`](./WINDOWS_NVIDIA_GATE_HANDOFF.md)
    + `npm run windows-nvidia:pack` (manifest adapter, pas Electron pour la gate).
14. ~~Soak 10 min mur Balanced lite~~ →
    `validation-artifacts/macos-m4-soak-10m-balanced-lite-20260804`
    (~25 runs, worst=no-go sample-count + 1 timeout warmup, **deviceLost=false** ;
    perf variable GPU p50 20–400 ms sous charge machine — honesty, pas claim 60 Hz).
15. ~~Windows différé~~ (utilisateur sans temps) — handoff doc/pack restent prêts.
16. ~~Étude plan voisinages GPU préconstruit~~ → `gpuPrebuildFeasibility` dans
    l’oracle petites cellules (`csr-…-feasibility-v1`, rebuild on collision revision only).
17. ~~Prototype ownership CSR sur RHS extensif (CPU)~~ →
    `csr-ownership-weighted-pressure-rhs-gather-v1` + diagnostic
    `runSmallCellOwnershipCsrDiagnostic` ; soak warmup timeout élargi (45s min / 45×).
18. ~~Bind CSR → TSL opt-in ownership gather~~ →
    mode `redistribute-rhs-ownership` + layout
    `csr-recipient-gather-offsets-sources-weights-v1` dans
    `volume/divergence-finalize` ; clamp défaut ; fallback clamp si CSR absent.
19. ~~UI + parité GPU ownership~~ →
    `clamp-one-ring-csr-ownership-gpu-divergence-parity-v2` ;
    bouton « Valider ownership CSR » ; readback raw+divergence vs miroir CPU ;
    `window.__FLAME_LAB_OWNERSHIP_CSR_RESULT__`.
20. ~~Scène 3D par défaut flamme au sol~~ (`ground-flame`, plus de théière au boot).
21. ~~**Profilage + performances** (sans Win)~~ — **clos localement**
    - outils : HUD FPS + frametime rAF p50/p95, `getRuntimeHealth` v3, `getPerformanceSnapshot`
      (+ `qualityProfile` budget) ;
    - Safe interactif : ray **10** / scale **0,50** / pression 2 / samples 2k ;
      denoise+bloom off ; `shadowsEnabled=false` ; `cheapVolumeSampling` ;
      DPR ≤ 1,5 ; max 4 sous-pas ; skip AABB/`setFromObject` pose stable ;
      skip resolve emission si 0 write ; timestamp 250 ms ;
    - observation Metal :
      `validation-artifacts/macos-m4-interactive-perf-20260805/` +
      `LATEST_MACOS_INTERACTIVE_PERF.json` ;
      GPU render p95 ~46 → ~19–21 ms ; FPS ~60 headless ;
    - **stop rule** : plateau vsync ; pas de claim multi-GPU ;
    - ~~look polish Safe + Planar~~ ; ~~panel chrome + look restraint~~ ;
      modes Performance / Équilibré / Référence / Cinéma ;
      émetteurs graphite (pas orange) ; 2D moins vorticity.
22. ~~**Debug + advice perf + SOTA**~~ — HUD bottleneck, health **v3**, snapshot
    **v2** + `performanceAdvisor` ; early-out scatter densité ; compteurs
    émission frame ; doc [`STATE_OF_THE_ART_VOLUME_FIRE.md`](./STATE_OF_THE_ART_VOLUME_FIRE.md).
23. ~~**Blue-noise + ray throttle**~~ — tile 64² + pas effectifs adaptatifs sous
    charge ; métriques `effectiveRaySteps` / `adaptiveRayActive`.
24. ~~**Hybrid CPU/GPU budget**~~ — `hybridBudget.ts` : pression/scale/sous-pas
    + ray pilotés par timestamps ; overlap lumières après compute.
    Extension macOS 2026-08-29 : signal p95 après trois mesures, préchauffage
    scène/post-traitement avant `ready`, verrou Auto/Fixe direct et chargement
    différé des surfaces Labo/Profiler (-10,7 % sur le chunk initial gzip local).
25. ~~**Empty-space sample + metrics cache + hybrid v2**~~ — warp/snoise si dense ;
    scene info metrics path ; émission dans le classifier.
26. Gate Win hors chemin (handoff prêt).
27. Pistes : RB-GS / MG 3D si `hybridMode=gpu-compute` stable Win/NVIDIA ;
    coarse occupancy empty-space skip.

## Roadmap amélioration — profilage, debugging et qualité d’itération

Cette piste reste distincte de la gate Windows/NVIDIA et ne modifie pas les
seuils physiques. Les mesures locales restent comparables uniquement sur une
même machine, un même navigateur, un même profil et une même scène.

| Priorité | Tranche | IA / effort | Livrable et critère de sortie |
|---|---|---|---|
| **P0 — fait** | Session de profilage HUD | **Terra · high** | `flame-lab-performance-session-v1` : buffer borné, repères, p05/p95, incidents, copie/export ; test déterministe et zéro readback ajouté. |
| **P1 — fait** | Registre d’événements runtime | **Terra · high** | Bus CPU borné (200 événements) pour contrôle structurel, opérations scène, backend/profil, rebuild/diagnostics et device lost ; injection dans la session et 40 derniers événements dans le dump agent. |
| **P1 — fait** | Comparateur A/B de sessions | **Luna · high** | Import borné de deux rapports v1, contexte enrichi adapter/backend/profil/grille/viewport/scénario, deltas absolus et relatifs CPU/GPU/FPS ; comparaison refusée dès qu’un contexte publié diverge, anciens rapports explicitement indicatifs. |
| **P1 — fait** | User Timing CPU | **Terra · high** | Scopes opt-in `simulation + soumission` et `rendu + postprocess` 2D/3D, 2 400 durées max, p50/p95 et nettoyage immédiat des entrées ; aucun instrument GPU supplémentaire. |
| **P1 — fait** | Viewport responsive et menus lisibles | **Sol · high** | Zones haute/basse sans positionnements concurrents, repli piloté par la largeur réelle du viewport, hauteurs `dvh`, panneau mobile scrollable et menus DialKit opaques/bornés. Fond local partagé 2D/3D : cinq couleurs, choix libre et motifs Aucun/Grille/Points/Damier ; le compose Planar réutilise son uniforme et sa passe existants. Contrat `responsive-layout:check` ; T3 vérifié à 360×640 et 1280×800 sans collision ni overflow horizontal. |
| **P2 — partiel** | Coûts GPU par groupes de passes | **Sol · xhigh** | Capture utilisateur d’un sous-pas compute : maintenance, advection/divergence, pression, projection/scalaires et émission. Les tableaux sont marqués comme compute pour les UID r185 ; le découpage temporaire est signalé. Raymarch/ombre/denoise/bloom restent agrégés, faute de labels publics stables dans `PostProcessing` r185. |
| **P2 — partiel** | Registre ressources / reallocations | **Sol · high** | Compteurs bornés create/destroy observés, resize explicite, mémoire/pic/RT/textures/buffers via `renderer.info`, sans référence GPU dans React. Couverture annoncée `Three-managed` : les ressources WebGPU natives du solveur Planar restent à instrumenter. |
| **P2 — fait** | Parité Planar2D timestamp GPU | **Sol · high** | Compute p50/p95 par paires de queries sommées sur les soumissions MAC d’une frame échantillonnée ; render p50/p95 via Three r185. Résolution toutes les 500 ms au plus, fallback `unavailable/error` explicite et aucun mapping par frame. |
| **P2 — compatibilité runtime validée** | Raymarch manuel 256 | **Luna · high** | Limite unique 8–256 partagée par descriptor, scène v1 et capture HQ ; profils conservateurs inchangés, Auto adaptatif et Fixe exact. Le smoke T3/Apple Metal a atteint 256 pas effectifs, timestamps actifs, sans erreur WebGPU ni perte de device (render p50 ≈ 42,2 ms, p95 ≈ 113,4 ms ; compute p95 ≈ 28,0 ms). Ces timings restent indicatifs car l'aperçu masqué nécessitait un shim rAF ; la campagne Chrome visible/native reste requise avant toute promesse de FPS. |
| **P3 — fait** | Bundle de diagnostic en un clic | **Terra · high** | `flame-lab-diagnostic-bundle-v1` : JSON local borné à 4 Mio avec environnement, snapshot perf, dernière session, dump agent, 80 événements et 40 erreurs filtrées ; manifeste visible, aucun asset de scène, stockage local, champ GPU ni readback ajouté. |
| **P3 — fait** | Baselines locales versionnées | **Luna · high** | Bibliothèque IndexedDB dédiée par adapter/navigateur/backend/profil/grille/viewport-DPR/scénario, versions d’application et médiane ; comparaison locale éligible après 5 répétitions validées de chaque côté, sans claim statistique ni SLA multi-GPU. |
| **P3 — partiel** | Légendes des vues debug | **Terra · medium** | Les vues 2D/3D indiquent désormais unité, plage, zéro, saturation et source du champ, dans une légende compacte qui reste disponible à 360 px. Restent les raccourcis clavier et la sérialisation dans le workspace. |
| **P4** | Drawer Profiler du workbench | **Terra · xhigh** | Sortir les sessions longues du HUD vers le drawer prévu par `UI_WORKBENCH_SPEC.md`, conserver le HUD comme alerte compacte, navigation clavier et vue mobile viewer. |
| **P4** | Campagnes performance reproductibles | **Sol · xhigh** | Caméra et interactions scriptées, warmup borné, 5 répétitions minimum, médiane/p95, artefacts JSON+PNG ; matrice macOS puis gate Windows/NVIDIA séparée. |

### Ordre exécuté et suites restantes

1. **Fait — P1 registre + User Timing** : explique les spikes CPU et corrèle les hitches
   avec les actions utilisateur sans toucher au GPU.
2. **Fait — P1 comparateur A/B** : transforme les optimisations en décisions mesurées.
3. **Partiel — P2 groupes GPU + reallocations** : APIs Three r185 vérifiées et
   agrégats conservés ; raymarch/postprocess restent volontairement agrégés et
   les ressources WebGPU natives Planar ne sont pas encore toutes instrumentées.
4. **Fait — P1 responsive** : les overlays du viewport partagent désormais des
   zones de layout ; les menus DialKit restent opaques, bornés et scrollables.
5. **Fait — P3 bundle + baselines locales** : facilite les rapports reproductibles et
   la correction des régressions.
6. **Partiel — P3 légendes** : échelles documentées et layout mobile livré ;
   raccourcis et workspace restent à faire.
7. **À faire — P4 drawer + campagnes** : évolution de surface et validation multi-machine,
   à ne pas mélanger avec la gate physique des collisions mobiles.

### Stop rules

- aucun readback volumique, mapping timestamp ou allocation de query par frame ;
- aucune ressource GPU, scène ou historique de simulation stocké dans React ;
- ne pas additionner compute et render comme s’ils décrivaient nécessairement la
  même frame présentée ;
- ne pas comparer deux sessions dont adapter, backend, profil ou fixture diffèrent
  sans afficher un statut **non comparable** ;

### Implémenté : bundle de diagnostic local

```text
flame-lab-diagnostic-bundle-v1
```

- export JSON versionné depuis la session de profilage du HUD ;
- taille totale refusée au-delà de 4 Mio ;
- registre console CPU borné à 80 entrées, dont 40 au plus sont exportées ;
- toutes les erreurs et uniquement les avertissements liés à Flame Lab,
  WebGPU, Three, shaders, ressources ou collisions sont retenus ;
- doublons rapprochés coalescés, URL sans query/hash, secrets usuels et noms de
  comptes locaux expurgés ;
- environnement, snapshot performance, dernière session terminée, dump agent et
  événements runtime déjà publiés uniquement ;
- aucun document de scène, fichier importé, contenu IndexedDB/localStorage,
  texture ou champ GPU ; aucun readback déclenché ;
- contrat déterministe : `npm run diagnostic-bundle:behavior`.
- un instrument dont le coût perturbe de plus de 2 % la médiane de référence doit
  être désactivable et documenté ;
- aucun résultat local ne devient une promesse 60 Hz multi-plateforme.

### Implémenté : baselines locales versionnées

```text
flame-lab-local-performance-baseline-record-v1
flame-lab-local-performance-baseline-summary-v1
flame-lab-local-performance-baseline-export-v1
```

- base IndexedDB `flame-lab-performance-baselines`, séparée de
  `flame-lab-scene-assets` et ne contenant aucun asset ou document de scène ;
- rapports v1 systématiquement revalidés et clonés par
  `parsePerformanceSessionReport` à l’entrée, à la lecture, dans les médianes et
  dans les exports ;
- clé exacte : adaptateur + `userAgent` navigateur + backend + profil + grille +
  viewport/DPR + scénario ; toute divergence rend deux versions non comparables ;
- groupement des répétitions par version d’application, médiane affichable dès
  la première répétition, mais verdict interdit avant **5 rapports validés pour
  chacune** des deux versions ;
- verdict limité à une tendance ou une **régression possible**, sans
  significativité statistique et sans SLA multi-GPU ;
- LRU borné à 48 rapports et 24 Mio, avec suppression et export explicites ;
- fallback mémoire non persistant et motif quota/indisponibilité visibles dans
  l’interface ; aucun readback, timestamp ou travail GPU supplémentaire ;
- contrat pur : `npm run performance-baseline:behavior` (corruption, version
  future, médiane 5×5, contexte divergent, éviction et quota).

La logique pure, le fallback et les bornes sont testés. Le smoke navigateur du
2026-08-11 a aussi validé le chemin IndexedDB réel : ajout d'une répétition,
relecture après navigation/rechargement, export puis suppression explicite. Le
fallback de quota reste couvert par le test pur ; aucune saturation réelle du
quota navigateur n'a été provoquée.

### Architecture React et dette React Doctor

Les extractions déjà couvertes par leurs contrats ciblés séparent le
coordinateur atomique d’opérations, le workspace de scène, le contrôleur des
diagnostics, l’API agent v10, les catégories du panneau Volume3D et le registre
`ParameterDescriptor`. Elles ne placent ni moteur, ni ressource GPU, ni snapshot
volumique dans l’état React.

Scan **2026-08-13** : React Doctor **84/100**, 15 warnings, **0 erreur**,
**0 diagnostic actionnable** restant (7 `await` séquentiels + faux positif
Blob + P3 dialog/taille). Détail : [`docs/DEPENDENCY_STATUS.md`](./DEPENDENCY_STATUS.md).

### Smoke fonctionnel roadmap — 2026-08-11

- `npm run validate:project`, `npm run typecheck` et `npm run build` : réussis ;
- Planar2D Apple Metal : preset **Fumée** puis accès direct **Performance**, une
  soumission par frame mesurée, timestamps compute/rendu actifs et aucune erreur
  applicative observée ;
- baselines locales : ajout, persistance après rechargement, export et suppression
  dans la base réelle `flame-lab-performance-baselines` ;
- DialKit : range natif associé, focus visible et `ArrowRight` vérifiés en runtime ;
- Volume3D : politique **Fixe**, 256 pas demandés et effectifs, timestamps actifs,
  `deviceLost: false`, puis restauration du profil Safe à 22 pas et échelle 0,52.

L'aperçu collaboratif était masqué et suspendait le rAF natif. Les frames ont été
avancées par un shim page-only ; les p95 GPU observés prouvent l'exécution des
passes mais ne constituent pas une baseline de performance comparable. Une
campagne dans un Chrome visible, avec rAF natif, cinq répétitions et artefacts
archivés reste la prochaine étape performance locale.

## Gate multi-plateforme — `0.6.6-browser-scripted-rigid-motion-campaign-validation`

Objectif : exécuter sur Windows 11, Chrome/Edge et NVIDIA les cinq trajectoires `smooth-out-and-back-rigid-trajectory-v1`, archiver les rapports `scripted-relative-wall-trajectory-campaign-v1`, vérifier la restauration de scène/champs et calibrer les seuils provisoires de pénétration, fumée interne, divergence et suivi de vitesse.

**Piste macOS** : smoke Metal figé localement (voir section ci-dessus). Les artefacts Apple Silicon **complètent** mais ne remplacent pas la matrice Windows/NVIDIA.

### Méthodes à valider

```text
reference-field-rigid-warp-moving-wall-v1
warped-sdf-face-fraction-v1
warped-reference-sdf-relative-moving-wall-flux-v1
```

La gate doit démontrer :

### Matrice de campagne rigide

- préréglages : translation lente/rapide, rotation lente/rapide et mouvement combiné ;
- profils : Safe, Balanced et Reference ;
- géométries : cube fermé, théière et GLB fermé utilisateur ;
- sorties : JSON schema 1, PNG, CPU/GPU, pénétration relative, flux, fumée solide, divergence et erreur de suivi ;
- répétitions : plusieurs campagnes consécutives puis soak de dix minutes ;
- restauration : document logique et champs `RGBA16F` lorsque disponibles.


- un champ collision de référence conservé pendant le mouvement ;
- aucune revoxelisation par frame ;
- translation et rotation cohérentes ;
- vitesse de paroi `v + omega × (x-c)` ;
- absence de pénétration relative macroscopique ;
- conservation de la distinction flux absolu / flux relatif ;
- fumée et vitesse relative à l’intérieur du solide warpé ;
- divergence à l’interface mobile ;
- free-slip et no-slip relatifs ;
- clamps de vitesse sans `NaN` ni impulsion au redémarrage ;
- invalidation et rebuild après changement d'échelle ;
- absence de readback volumique par frame ;
- stabilité de dix minutes.

### Build reproductible

```text
package-lock.json
npm ci
typecheck réel
build Vite
preview local
```

### Matrice minimale

Profils :

```text
Safe
Balanced
Reference
```

Fixtures mobiles :

```text
cube fermé
théière
GLB utilisateur fermé
```

Mouvements :

```text
translation lente / rapide
rotation lente / rapide
pause puis reprise
auto-rotation
changement d'échelle imposant un rebuild
```

Conditions de paroi :

```text
couplage 0 / 0,5 / 1
free-slip
no-slip relatif
```

Les modes statiques restent une matrice de régression :

```text
sdf
geometric-supersampled
geometric-contour
geometric-cutcell
```

avec :

```text
shared-face-boolean-union-divergence-volume-v2
open-face-priority-overlapping-neighborhood-v1
equal-ownership-weighted-state-redistribution-v1
open-face-weighted-pressure-rhs-gather-v1
redistribute-rhs
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
2 / 4 / 6 / 8 / 12 / 16
```

### Mesures

- mode demandé, état actif et raison de fallback ;
- vitesses linéaire et angulaire, clamps et couplage ;
- pénétration et flux normaux relatifs à la paroi ;
- fumée et température dans le solide ;
- divergence à l'interface ;
- comparaison au même objet statique après rebuild ;
- résidu Jacobi et conservation du RHS comme contrôles de régression ;
- coût CPU de pose et coût compute GPU ;
- temps simulé abandonné et frames en surcharge ;
- cinquante mouvements, resets et rebuilds ;
- soak de dix minutes.

Critère de sortie : rapports JSON `schemaVersion: 25`, captures PNG et environnement documenté pour chaque cellule retenue de la matrice.

## 0.6.4 — fractions géométriques cohérentes

### Implémenté

- fractions polygonales partagées X/Y/Z ;
- union booléenne 2D des polygones coplanaires ;
- méthode `plane-contour-even-odd-boolean-union-shared-face-v2` ;
- volumes par clipping triangle/cellule et théorème de la divergence ;
- méthode `shared-face-boolean-union-divergence-volume-v2` ;
- correction de winding et cavités orientées ;
- contrôle `rgba8-shared-face-cell-volume-operator-consistency-v1` ;
- fallback cut-cell → SDF ;
- rapport runtime `schemaVersion: 25`.

### Restant

1. comparaison CPU/GPU effective du champ quantifié ;
2. validation de convergence du Jacobi TSL ;
3. calibration des seuils de fiabilité ;
4. comparaison `RGBA8` / format plus précis ;
5. archivage de la baseline navigateur.

## 0.6.5 — petites cellules et conservation

### Implémenté : oracle CPU

```text
open-face-priority-overlapping-neighborhood-v1
equal-ownership-weighted-state-redistribution-v1
```

- voisinages recouvrants ;
- ownership weights ;
- conservation pondérée ;
- état constant et bornes ;
- comparaison au clamp ;
- Worker, interface, export et API navigateur.

### Implémenté : première passe GPU expérimentale

```text
open-face-weighted-pressure-rhs-gather-v1
```

- `volume/divergence-raw` ;
- `volume/divergence-finalize` ;
- gather à un anneau ;
- poids par aperture partagée et fraction fluide destinataire ;
- mélange continu par force ;
- clamp conservé après redistribution ;
- un dispatch supplémentaire ;
- mode opt-in, clamp toujours par défaut ;
- miroir CPU et tests de conservation globale.

### Implémenté : diagnostic runtime utilisateur

```text
dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1
threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1
```

- même vitesse pré-projection pour les deux chemins ;
- sauvegarde et restauration GPU de `pressureA` ;
- cinq readbacks ponctuels `RGBA16F` ;
- conservation globale du RHS extensif ;
- comparaison au miroir CPU à un anneau ;
- résidus de pression globaux et petites cellules ;
- rapport autonome schema 1 ;
- rapport runtime `schemaVersion: 25` ;
- API navigateur `apiVersion: 10` ;
- aucun readback par frame.

### Implémenté : sweep de convergence de pression

```text
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
lowest-iteration-within-residual-floor-tolerance-v1
```

- même `velocityB`, même RHS et même divergence pour tous les points ;
- même warm start `pressureA` restauré avant chaque budget ;
- budgets par défaut 2 / 4 / 6 / 8 / 12 / 16 ;
- résidus globaux et petites cellules ;
- comparaison de pression après retrait de la jauge additive ;
- détection des hausses non monotones et des retours décroissants ;
- recommandation heuristique du plus petit budget proche du plancher mesuré ;
- restauration finale de `pressureA` et du mode de stabilisation ;
- rapport autonome schema 1 ;
- intégration au rapport runtime `schemaVersion: 25` ;
- API navigateur `apiVersion: 10` ;
- aucun readback par frame.

### Étapes suivantes

1. ~~valider la compilation TSL et l’exécution WebGPU~~ (smoke macOS Metal) ;
2. ~~sweep convergence + RHS sur Safe, Balanced et Reference~~ (matrice 20260804b) ;
3. ~~plancher de résidu / recommandation Jacobi × 4 apertures~~ (matrice 20260804b ;
   contour/cutcell fallback SDF sur théière ; supersampled reste actif) ;
4. ~~conservation, miroir CPU, résidus clamp/redis × 4 apertures~~ (consR ~1e-6,
   mirrorR ~1e-6…2e-4 selon cellule) ;
5. ~~mesurer le coût du dispatch supplémentaire et des readbacks~~ (cost-20260804c ;
   production = raw+finalize toujours, pas de 3ᵉ dispatch redistribute ; Δ path
   redis vs clamp ~0–1 ms wall ; readbacks user-triggered 20–156 MiB) ;
6. ~~comparer clamp, gather GPU et oracle CPU~~ (tri-compare-20260804d ;
   conservation GPU ~1e-6 ; miroir one-ring ~1e-6…1e-5 ; WSR fluid mass ~1e-18,
   maxOverlap 8–13 ; collision baseline toujours vacuous) ;
7. ~~étudier un plan de voisinages GPU préconstruit~~ (faisabilité CSR dans
   `gpuPrebuildFeasibility` ; pas encore de kernel TSL) ;
8. ~~ownership pass CPU sur RHS extensif (CSR)~~ ; reste : prototype **TSL** opt-in ;
9. étendre séparément aux scalaires et à la quantité de mouvement ;
10. comparer redistribution, fusion de cellules et limitation locale de flux.

Le gather GPU ne doit devenir le défaut qu'après une baseline reproductible et une absence de régression sur les scènes ouvertes, fermées et sous-résolues.

## 0.6.6 — solides mobiles

### Implémenté dans `0.6.6-alpha.3`

- un émetteur sélectionné peut utiliser un champ collision de référence ;
- warp current→reference par matrices monde ;
- normales transformées vers la pose courante ;
- vitesse de paroi linéaire + angulaire ;
- divergence et projection relatives à la paroi ;
- apertures mobiles reconstruites depuis la SDF warpée ;
- clamps cinématiques et fallback après changement d'échelle ;
- aucun readback ni rebuild par frame.

### Restant

- plusieurs solides mobiles ;
- apertures directionnelles géométriques tournées ;
- solides déformables/skinnés ;
- couplage bidirectionnel fluide/rigide ;
- validation navigateur et GPU.


- vitesse de paroi ;
- reconstruction incrémentale ou voxelisation GPU ;
- objets animés et skinnés ;
- couplage de quantité de mouvement ;
- invalidation temporelle et cache ;
- tests de translation et rotation rigides.

## 0.7 — combustion et extinction physique

Champs cibles :

```text
fuel
oxygen
products
enthalpy / temperature
soot
water vapor
solid temperature
pyrolysis rate
char fraction
```

Étapes :

1. réaction globale fuel/O₂ ;
2. source de chaleur et densité variable ;
3. divergence low-Mach ;
4. suie et rendu physiquement informé ;
5. pyrolyse de solides ;
6. gouttelettes, évaporation et chaleur latente ;
7. extinction locale ;
8. validation Cantera/FDS/PeleLMeX.

## Track Planar2D

Le backend Planar2D reste conservé :

- métriques GPU et cas manufacturés ;
- low-Mach à densité variable ;
- tables Cantera `Z × c × Δh` ;
- transport conservatif ;
- validation scientifique.

## Règle de progression

```text
build et navigateur
→ validation petite cellule
→ solides mobiles
→ thermochimie
```
