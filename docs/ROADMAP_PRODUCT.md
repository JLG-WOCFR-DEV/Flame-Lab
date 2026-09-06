# Roadmap produit — Flame Lab (spécification d’exécution)

**Version :** `0.6.6-alpha.3`  
**Date :** 2026-08-13  
**Statut :** spec d’exécution. Ne remplace pas `ROADMAP_ACTIVE.md` (gates physiques). Complète `ROADMAP_UX_RENDER.md` (vagues déjà livrées).

Une PR = une intention. UX ≠ cut-cell ≠ Slang ≠ Windows/NVIDIA.

---

## 0. Promesse et non-promesses

### Promesse

Le meilleur **workbench navigateur** pour composer, regarder et inspecter une flamme :

- 10 s : flamme belle, ~60 Hz ressenti, viewport plein cadre ;
- 30 s : 2D ou 3D choisi, preset compris, Pause / Vitesse / Look trouvés ;
- jamais : la sim meurt au zoom, au switch backend, ou sur un `ExternalTexture.needsUpdate` ;
- à la demande : Labo. Création ne le voit pas.

### Genre à gagner

Pas Houdini, EmberGen, Niagara, FDS.  
Le genre : **outil WebGPU interactif honnête**, dual-backend, scène versionnée, diagnostics user-triggered.

### Non-promesses (interdites dans toute PR UX)

- claim 60 Hz Windows / multi-GPU ;
- crop UV 2D présenté comme grille plus fine ;
- « Couper injection » = extinction physique ;
- cut-cell / contour / gather RHS présentés comme production ;
- readback, `mapAsync`, `copyTextureToBuffer` par frame ;
- ressource GPU / snapshot volumique dans React ;
- densify MAC 2D sans proto blit qui survit à 20 zoom/pan.

### Trois publics

| Public | Succès | Surfaces autorisées |
|---|---|---|
| Auteur | Belle flamme, export, A/B look | Création, barre, inspecteur, Rendu |
| TD realtime | Coût lisible, pas de device lost | Status strip, drawer Profiler, hybrid |
| Chercheur | Campagnes, oracles, rapports | Labo uniquement |

---

## 1. Anatomie cible (Création)

```text
┌ App bar 48 px ─────────────────────────────────────────────────────────┐
│ Flame Lab │ 2D  3D │ ⏮ ⏯  0.5×━━1×━━2×  00:12.4 │ 60 Hz │
│                                      Créa.  Perf  ⌘K                   │
├────┬──────────────────────────────────────────────────┬────────────────┤
│ 🎬 │ Scène  [+ Flamme] [+ Objet ▾]                    │ Sélection      │
│ 🔥 │                                                  │ Émetteur 01    │
│ 💨 │              VIEWPORT                            │ Débit · T°     │
│ 👁 │              (aucun HUD)                         │ Densité        │
│ 🛡 │           [↶ ↷  ·  ⌂  ?]                         │ [Allumer]      │
│    │                                                  │ ─────────────  │
│    │                                                  │ Budget Look↔   │
│    │                                                  │ (Fichier/domaine│
│    │                                                  │  repliés)      │
├────┴──────────────────────────────────────────────────┴────────────────┤
│ 00:12.4  60 FPS  4/12 ms  768²  crop UV  injection on  Volume3D        │
└────────────────────────────────────────────────────────────────────────┘
```

**Une action = un endroit** (sauf mobile) :

| Action | Endroit unique |
|---|---|
| Pause / vitesse / reset / timecode | App bar |
| 2D / 3D | App bar |
| Profil grille 3D | App bar |
| 60 Hz | App bar (+ ⌘K) |
| Injection globale | App bar |
| Créa / Labo | App bar (`L`) |
| Profiler | Drawer (`P`), pas le viewport |
| FPS / GPU / grille | Status strip (Création) ; HUD seulement en Labo |
| Props émetteur | Inspecteur |
| Diagnostics GPU | Labo · Solides · Mesures |

---

## 2. Invariants techniques (toute tranche)

1. Un `GPUDevice` par backend actif. Switch = teardown complet.
2. Aucun champ GPU, scène Three ou snapshot volumique dans React.
3. Aucun readback / timestamp query / allocation par frame ajouté.
4. Rebuild collision / solveur : pause → `onSubmittedWorkDone` → dispose → create → fallback → resume.
5. `ExternalTexture` : jamais `needsUpdate` pour un crop UV.
6. `ENABLE_PLANAR_MAC_DENSIFY` est `true` après proto blit + smoke ; rollback `?planarDensify=0`.
7. Hybrid + Safe restent le défaut interactif.
8. `validate:project` (au minimum `validate:static` + typecheck) après chaque vague livrée.
9. Tests réellement exécutés documentés ; aucun résultat navigateur inventé.

---

## 3. Horizon A — cohérence (exécution maintenant)

Objectif : une seule app. **Zéro changement de solveur.**

### A0 — Grille 2D réelle dans le status strip

**Problème.** `WorkbenchStatusStrip` affiche `'768²'` en dur. L’overlay viewport publie déjà `sim.resolution` (768 tant que densify est off). Mentir dans le strip casse la confiance.

**Comportement cible**

- `SimulationMetrics.gridResolution` = largeur MAC **effective** (`sim.resolution`), pas `planarResolutionForRoiScale`.
- `SimulationMetrics.viewScale` = échelle UV (1 = domaine entier).
- Strip : `{gridResolution}²` ou `—` si 0.
- Overlay et strip disent le même nombre.
- Panneau 2D Labo : plus de `MAC 768 × 768` en dur.

**Fichiers**

| Fichier | Changement |
|---|---|
| `src/types.ts` | `gridResolution?: number`, `viewScale?: number` |
| `src/app-shell/appRuntimeDefaults.ts` | `gridResolution: 0`, `viewScale: 1` |
| `src/components/FlameViewport.tsx` | publier les deux dans `onMetrics` (500 ms, déjà) |
| `src/components/WorkbenchStatusStrip.tsx` | lire `planar.gridResolution` |
| `src/components/PlanarControlPanel.tsx` | facts grid depuis metrics |
| `scripts/test-workbench-product.mjs` | contrat : pas de `'768²'` littéral dans le strip |

**Tests**

- `npm run workbench:behavior`
- `npm run responsive-layout:check`
- `npm run planar-focus-lifecycle:check` (ne doit pas régresser)

**Anti-scope.** Ne pas réactiver densify. Ne pas changer `SIMULATION_WIDTH`.

**Critère de sortie.** Grep `WorkbenchStatusStrip` : zéro `'768²'`. Overlay et strip identiques à 768 au boot.

---

### A1 — Parité châssis 2D

**Problème.** 3D a 60 Hz + profils. 2D a un bouton Performance **dans le panneau**. DialKit Fluide a déjà perdu la vitesse ; `PLANAR_DIAL_KEYS` du panneau la liste encore pour le reset.

**Comportement cible**

- Bouton **60 Hz** en barre aussi en 2D : applique `PLANAR_PERFORMANCE_VALUES` (multigrille allégée, shadow off). Pas de changement de résolution MAC.
- ⌘K : « Preset 60 Hz · 2D ».
- Reset groupe Fluide 2D : plus `simulationSpeed` (la barre est la source).
- Overlay 2D : copy honnête — « crop UV, grille inchangée », plus « recalcul densifié ».
- Hint bas viewport : plus « placement UV densifié ».

**Fichiers**

| Fichier | Changement |
|---|---|
| `src/app-shell/buildAppShellProps.ts` | `onApplySixtyHzLook` aussi en 2D |
| `src/components/WorkbenchAppBar.tsx` | 60 Hz si callback, pas seulement `isVolume` |
| `src/hooks/useWorkbenchChrome.ts` | commande palette 2D |
| `src/components/PlanarControlPanel.tsx` | retirer `simulationSpeed` de `PLANAR_DIAL_KEYS` |
| `src/components/PlanarViewOverlay.tsx` | tooltips |
| `src/app-shell/AppViewportStage.tsx` | hint (string only, budget lignes) |

**Tests.** `workbench:behavior` + `controls:check` (DialKit Fluide sans speed).

**Anti-scope.** Pas de profils Safe/Balanced/Cinéma 2D (pas de grille 3D). Pas de densify.

**Critère de sortie.** En 2D, un clic barre « 60 Hz » allège le solveur ; la vitesse n’apparaît que dans la barre.

---

### A2 — Une surface perf

**État déjà livré.** HUD masqué en Création sauf drawer Profiler. Title masqué. Strip = metrics home.

**Reste**

- ~~Catégorie 2D **Solveur** cachée en Création (comme Labo 3D).~~
- ~~Titre Labo / HUD / snapshot : grille MAC live, plus `768²` / `768×768` en dur.~~
- Pas de nouveau HUD.

**Fichiers.** `PlanarControlPanel.tsx` (`audienceMode`), `AppViewportStage.tsx`, `PerformanceHud.tsx`, `performanceSnapshot.ts`.

**Critère de sortie.** Création 2D : 0 facts-grid GPU dans le panneau. Labo 2D : Solveur visible. Caption, HUD et snapshot 2D lisent `gridResolution`.

---

### A3 — Inspecteur d’abord (3D Création)

**Problème.** L’inspecteur existe au-dessus du scroll, mais Scène ouvre encore budget + domaine + fichier. Sensation « manuel ».

**Comportement cible (Création)**

- Inspecteur reste sticky (déjà).
- Catégorie Scène : **Budget Look ↔ Physique** visible ; **Domaine et fichier** dans un seul `ControlSection` replié.
- Labo : inchangé (Quality + Domain + Persistence séparés).

**Fichiers.** `VolumePrincipalCategory.tsx`, `VolumeControlPanel.tsx` (passer `audienceMode`).

**Anti-scope.** Ne pas supprimer l’I/O scène. Ne pas changer le schéma `.flame-scene`.

**Critère de sortie.** Boot Création 3D : on voit l’émetteur + le triad, pas 8 sliders de domaine.

---

### A4 — Solides Créa vs Labo

**État déjà livré.** Onglets Réglages / Mouvement / Mesures. Mesures = Labo. Campagne / flux relatif = Labo.

**Reste (Création · Réglages)**

Visible : activation, source géométrie, remplissage, glissement.  
Caché : fermeture morpho, filtre composantes, bande distance, mode aperture expérimental, petite cellule, notes longues.

Labo · Réglages : tout le formulaire actuel.

**Fichiers.** `VolumeSolidsCategory.tsx` (`SolidsGeometryControls` + `audienceMode`).

**Tests.** `test-workbench-preferences.mjs` : les chaînes Mesures / CSR / campagne restent dans le fichier (Labo).

**Anti-scope.** Ne pas extraire encore en deux fichiers (risque contrats). Ne pas changer les defaults collision.

**Critère de sortie.** Création : on active une collision sans voir « cut-cell » ni « ownership CSR ».

---

### A4.1 — Flag `advanced` + labels Création (livré 2026-08-13)

Les descripteurs Volume ont un `advanced` explicite. En Création, DialKit et sliders natifs masquent `advanced: true` (`CREATION_HIDES_ADVANCED_PARAMETERS`, rollback = `false`). Labo inchangé. Labels FR seulement (`Répulsion solide`, `Pas de rendu (raymarch)`) — clés sérialisées intactes. Notice hybride en phrases courtes.

Exception look : `raySteps`, `renderScale` et `denoiseStrength` restent `advanced: false` (paliers manuels + curseur Fichier). En Création, DialKit Rendu masque `budgetRendu` et ouvre `feuEtCouleur` ; Auto/Fixe et le post-process détaillé restent Labo.

---

### A5 — Badges d’honnêteté

Pastilles **persistantes** dans le status strip, pas de prose.

| Badge | Condition | Ton | Copy |
|---|---|---|---|
| `crop UV` | 2D et `viewScale < 0.995` | warn | Zoom = crop, grille inchangée |
| `simu N%` | 3D et `simulationQuality < 1` | warn | déjà là |
| `injection off` | 3D et `!emissionEnabled` | warn | Pas une extinction |
| `contour` / `cut-cell` | 3D et mode demandé ≠ `sdf` | warn | Expérimental |

**Fichiers.** `WorkbenchStatusStrip.tsx`, `AppShell.tsx`, `buildAppShellProps.ts`, `styles.css`.

**Anti-scope.** Pas de modal. Pas de badge « 60 Hz garanti ».

---

### A6 — Onboarding 3 bulles

**Une fois** par navigateur (`workbenchPreferences.onboardingDismissed`).

| # | Ancre visuelle | Texte |
|---|---|---|
| 1 | Barre transport | Pause, vitesse et 60 Hz sont ici. Espace = pause. |
| 2 | Rail droit | Les icônes changent de métier. En Création le Labo est caché. |
| 3 | Bouton Créa./Labo | `L` bascule. Les diagnostics GPU restent en Labo. |

Actions : Suivant / Passer. Pas de blocage canvas après dismiss. Reduced-motion : pas d’animation.

**Fichiers.** `workbenchPreferences.ts`, `WorkbenchOnboarding.tsx`, `AppShell.tsx`, `useWorkbenchChrome.ts`, `styles.css`, `test-workbench-preferences.mjs`.

Onboarding = `<dialog>` **modeless** (`show`). La palette ⌘K = `<dialog>` **modal** (`showModal`). Ne pas inverser : un `showModal` sur l’onboarding volerait Espace.

**Anti-scope.** Pas de tour produit 12 étapes. Pas de video.

---

### A7 — Clavier (déjà là, à documenter seulement)

| Touche | Action |
|---|---|
| Espace | Pause |
| L | Créa / Labo |
| P | Profiler |
| ⌘K | Palette |
| N | Vue debug suivante |
| 1–4 | Qualité 3D |

Pas de nouvelle touche dans A. L’onboarding les cite.

---

## 4. Horizon B — viewport = produit (après A)

| ID | Livrable | Fichiers principaux | Tests | Interdit |
|---|---|---|---|---|
| **B1** | Toolbar viewport unique 2D/3D (home / follow / capture) | overlays, `AppViewportStage` | `responsive-layout:check` | nouveau solveur |
| **B2** | Home framing = bounds émetteur + domaine | `volumeCamera.ts` | `volume-camera:behavior` | setFromObject / frame |
| **B3** | Bookmarks caméra A/B/C | localStorage, pas GPU | test prefs | scène dans React |
| **B4** | Export still 3 clics | `highQualityCapture.ts` + wizard | `high-quality-capture:behavior` | readback/frame |
| **B5** | Look A/B one-click | `lookSnapshot.ts` UI | `look-snapshot:behavior` | |
| **B6** | Drawer unique profiler + timeline + logs | `WorkbenchProfilerDrawer` | workbench | HUD de retour en Création |
| **B7** | Densité compact / comfortable | prefs + CSS | | refonte tokens |
| **B8** | Légendes debug : raccourcis + workspace | `DebugViewLegend` | `debug-view-cycle` | |
| **B9** | Audit a11y barre | icon-buttons | `controls:check` | |

**Stop B.** Capture HQ et A/B look sans ouvrir Labo.

---

## 5. Horizon C — qualité perçue, budget intact

| ID | Livrable | Prérequis | Mesure | Interdit |
|---|---|---|---|---|
| **C1** | Empty-space / coarse occupancy | PR moteur isolée | capture GPU passes ×5, même scène | mixer aperture |
| **C2** | RCAS défaut Perf | déjà partiel 60 Hz | session A/B locale | claim FPS |
| **C3** | LUT / tone 1 slider | look only | snapshot look | changer Beer–Lambert |
| **C4** | Densify MAC blit | proto : 20 zoom/pan, 0 `Texture already initialized`, fallback résolution précédente | `planar-focus:smoke` + lifecycle | swap ExternalTexture live |
| **C5** | Timestamps 2D Chrome visible | rAF natif, 5× médiane | artefact JSON | shim T3 comme baseline |
| **C6** | MG 3D / RB-GS | goulot = `gpu-compute` **et** Win/NVIDIA | advisor | avant gate |

**Protocole C4 (seul chemin pour réactiver densify)**

1. Blit GPU ancien champ → nouveau, ou reset honnête documenté.
2. Dispose-first déjà dans `rebuildSolverForPlacement`.
3. Pas de `ExternalTexture.dispose()` + rebind mid-session.
4. Flag `ENABLE_PLANAR_MAC_DENSIFY` seulement après smoke Playwright vert **et** hard-refresh manuel.
5. Overlay / strip affichent la résolution **post-rebuild**, jamais le souhaité.

---

## 6. Hors chemin (ne pas mélanger)

| Sujet | Document | Quand |
|---|---|---|
| Gate Windows/NVIDIA rigid | `ROADMAP_ACTIVE.md`, `WINDOWS_NVIDIA_GATE_HANDOFF.md` | machine Win dédiée |
| Plusieurs solides mobiles | `RIGID_MOVING_SOLIDS.md` | après 0.6.6 validé |
| Combustion physique | jalon 0.7 | après petites cellules + solides |
| Port Slang 3D | `SLANG_3D_GATE.md` | après parité Volume3D |
| Refonte CSS / StyleX / light theme | spec workbench §1 | vague UI dédiée, pas A |

---

## 7. Ordre d’exécution et dépendances

```text
A0 grille metrics ────────┐
A1 60 Hz 2D + copy honnête┤──► A5 badges (lit viewScale / aperture)
A2 cacher Solveur Créa ───┘
A3 inspecteur / Scène repliée     (indépendant)
A4 Solides slim Créa              (indépendant)
A6 onboarding                     (après A1 pour citer 60 Hz 2D)
        │
        ▼
B1 toolbar → B4 export → B5 A/B
        │
        ▼
C1 empty-space (PR moteur)   C4 densify blit (proto d’abord)
```

Estimations honnêtes (une personne qui connaît le dépôt) :

| Vague | Durée | Risque |
|---|---|---|
| A0–A2 | 2–4 h | bas |
| A3–A5 | 3–6 h | bas |
| A6 | 2–3 h | bas |
| B1–B5 | 1–2 sem | moyen (caméra) |
| C1 | 3–7 j | moteur |
| C4 | bloqué jusqu’à proto | Three r185 |

---

## 8. Contrats de test à maintenir

| Commande | Protège |
|---|---|
| `npm run workbench:behavior` | prefs, Créa/Labo, Solides onglets, onboarding |
| `npm run responsive-layout:check` | zones overlay, strip, DialKit opaque |
| `npm run controls:check` | un range natif par slider DialKit |
| `npm run planar-focus-lifecycle:check` | densify off, dispose-first, pas de needsUpdate |
| `npm run flame-lab-test-api:behavior` | `waitUntilReady` 2D+3D |
| `npm run planar-focus:smoke` | e2e zoom 2D (preview Portly) |
| `npm run validate:project` | avant paquet / après vague |

Nouveau : `scripts/test-workbench-product.mjs` (contrats A0–A6, source-only).

---

## 9. Métriques de succès

| Métrique | Cible |
|---|---|
| Temps « jolie flamme 60 Hz » | ≤ 3 actions |
| Clics pause / vitesse | 1, barre |
| Diagnostics GPU en Création | 0 |
| Mort sim au zoom 2D | 0 |
| `'768²'` hardcodé dans le strip | 0 |
| `simulationSpeed` dans DialKit 2D | 0 |
| Readback ajouté à la frame | 0 |
| `validate:static` | vert |

---

## 10. État 2D à ne pas régresser (août 2026)

- `waitUntilReady` accepte Planar2D si viewport prêt.
- Crop UV sans `ExternalTexture.needsUpdate`.
- `ENABLE_PLANAR_MAC_DENSIFY = true` après proto blit + smoke/hard-refresh ; `?planarDensify=0` rollback.
- Smoke : `npm run planar-focus:smoke -- --url http://127.0.0.1:4180 --headless`.

---

## 11. Journal d’implémentation

### Vague copy densify — 2026-08-13

- Copy 2D alignée sur le flag on : crop immédiat + rebuild 1024² / reset honnête.
- Badge crop UV : `viewScale > 1.005`. Badge `reset MAC` si grille > 768².
- C6 non commencé (bloque sur goulot gpu-compute **et** Win/NVIDIA).

### Vague C4 flag + C5 — 2026-08-13

- C4 : flag production on ; rollback `?planarDensify=0`.
- C5 : capture native Planar2D, médiane ×5, JSON, visible dans le profiler.

### Vague C4 proto — 2026-08-13

- Display blit `planar-display-copy-v1` : une ExternalTexture, copy GPU, UV cover.
- Rebuild : dispose-first + reset honnête. Flag production toujours `false`.
- Proto : `?planarDensify=1` / `npm run planar-focus:smoke -- --densify`.

### Vague C2 + C3 — 2026-08-13

- C2 : RCAS opt-in via Netteté/Cinéma ; le profil `safe` utilise un départ de rayon médian stable et laisse RCAS off pour ne pas accentuer les marches.
- C3 : slider `toneLut` (ACES + contraste/lift), look only, identité à 0,5.
- C1 déjà en moteur (`coarseDensityOccupancy`). C4 densify toujours proto / flag off.

### Vague A — 2026-08-13

Livrée : A0, A1, A2, A3, A4, A5, A6.

### Vague B7–B9 — 2026-08-13

- Densité compact/comfortable persistée.
- Légendes : N/X/[ ], visibilité workspace.
- App bar a11y : raccourcis annoncés, labels FR.

### Vague B3 + B6 — 2026-08-13

- Bookmarks caméra A/B/C persistés, pose 3D / ROI 2D.
- Drawer Profiler : Sessions + Journal ; HUD viewport seulement en Labo.

### Vague B2 + B5 — 2026-08-13

- Home : `computeVolumeHomeCamera(domain, emitter)` + `syncCameraHomeEmitter` (metadata déjà cachée).
- Look A/B : barre toujours visible, slots persistés, apply one-click.

### Vague B1 + B4 — 2026-08-13

- Toolbar unique `ViewportToolbar` (home / follow / fly / crop / capture / `?`).
- Wizard HQ : seed → pas (96/128/192/256) → Exporter PNG.
- 2D : PNG canvas immédiat, honnête.
- Labo + ⌘K : one-shot HQ inchangé (`captureToken`).

Tests exécutés : voir le message de fin de session.
