# Roadmap UX / UI / rendu — Flame Lab

**Statut :** propositions (non engagées).  
**Contexte :** `0.6.6-alpha.3` · workbench partiel · Volume3D dense · Planar2D conservé.  
**Référence cible déjà écrite :** [`UI_WORKBENCH_SPEC.md`](./UI_WORKBENCH_SPEC.md).  
**Diagnostic utilisateur :** panneau « fouilli », trop de texte, contrôles communs 2D/3D à remonter.

Ce document priorise des **tranches livrables**. Chaque tranche reste isolée des gates physiques (Windows/NVIDIA, cut-cells, Slang).

---

## 1. Diagnostic de l’état actuel

### Ce qui est déjà bien

| Zone | Points forts |
|---|---|
| **App bar** | 2D/3D, pause, injection, profils qualité, Création/Labo, Profiler, ⌘K |
| **Modes audience** | Création cache le Labo (diagnostics) — bon levier densité |
| **Catégories** | Rail vertical Fichier / Vue / Sélection / Fluide / Rendu / Solides / Labo |
| **HUD perf** | Bottleneck, hybrid, capture GPU passes v2 |
| **Presets** | Look, budget Look/Physique, scènes Théière/Torche/Fumée |

### Ce qui crée le fouilli

1. **Triple redondance transport**  
   Pause / injection / profil qualité existent dans :
   - l’app bar ;
   - le chrome sticky du panneau 3D (`panel-sticky-actions`) ;
   - parfois DialKit / sections de texte.  
   → L’œil ne sait plus où est la source de vérité.

2. **Blocs d’intro textuels**  
   `panel-kicker` + `panel-copy` + notes `control-note` longues sous chaque slider.  
   Utile une fois, bruit permanent ensuite.

3. **Catégorie Scène surchargée**  
   Fichier + qualité + domaine + fidélité simu + caméra + presets budget + notes camera/ZQSD (~400 lignes Principal).  
   Trop de jobs pour un seul onglet.

4. **Solides / Labo**  
   VolumeSolids ~1700 lignes, Labo campagnes : densité expert nécessaire, mais le mode Création ne doit presque jamais les voir (déjà partiellement vrai).

5. **2D vs 3D asymétriques**  
   Vitesse de simulation, pause, reset existent des deux côtés mais ne partagent pas une **barre transport** unique. La vitesse n’est **pas** dans l’app bar.

6. **HUD + drawer + panneau**  
   Perf en HUD viewport, en drawer Profiler, et actions dans le panneau → trois surfaces « performance ».

7. **Écart avec la spec workbench**  
   La spec demande déjà : *icônes prioritaires, texte contextuel, transport central (play/speed/timecode)*. L’implémentation a divergé vers plus de copy pédagogique.

---

## 2. Principes de redesign (proposés)

1. **Une action = un endroit** (sauf mobile).  
   Transport → app bar uniquement. Qualité grille → app bar. Injection → app bar.

2. **Icône d’abord, label en hover / largeur confortable.**  
   Aligné `UI_WORKBENCH_SPEC` §1 et §4 (rail icône).

3. **Progressive disclosure**  
   - Création : 4–5 leviers max visibles par section.  
   - Labo : tout le reste.  
   - Notes : `?` tooltip ou « En savoir plus », pas un paragraphe sous chaque contrôle.

4. **2D et 3D partagent le châssis**  
   Même app bar transport, même status strip, même vocabulaire Pause / Vitesse / Reset.

5. **Viewport sacred**  
   Moins d’overlays textuels ; légendes debug compactes ; caméra + transport hors panneau droit.

6. **Ne pas mélanger**  
   UX pure ≠ refonte solveur ≠ gate Windows. Une PR = une intention.

---

## 3. Roadmap par phases

### Phase A — Désencombrer sans casser (1–2 tranches, impact immédiat)

| ID | Proposition | Détail | Effort | Impact |
|---|---|---|---|---|
| **A1** | **Transport unifié en app bar** | ✅ Pause + vitesse (`simulationSpeed` 2D/3D) + reset + inject en barre. DialKit Fluide n’expose plus la vitesse. | M | Très haut |
| **A2** | **Chrome panneau mince** | ✅ Kicker court · presets icon-only · domaine replié · notes compactes. Switch 2D/3D uniquement en barre. | S | Haut |
| **A3** | **Notes → tooltips** | ✅ `ControlHelp` (?) + `ControlSection.hint` ; prose longue → `data-tip`. Statuts runtime (hybrid, A/B) restent visibles. Avertissement « injection ≠ extinction » conservé en aide émetteur. | M | Haut |
| **A4** | **Scinder Principal** | ✅ Domaine / scène repliés ; Rendu secondaire replié (hybrid, A/B, post, lumières, diagnostic). Qualité+budget restent le focus Scène. | M | Haut |
| **A5** | **Rail icône-only par défaut** | ✅ Rail **vertical** à gauche du panneau (Water Pro) ; titre de catégorie dans le chrome ; tooltip à droite. | S | Moyen |

**Critère de succès A :** un utilisateur Création n’a plus de pause/injection dans le panneau ; la barre suffit pour piloter le temps.

---

### Phase B — Workbench « pro » (structure)

| ID | Proposition | Détail | Effort | Impact |
|---|---|---|---|---|
| **B1** | **Barre transport complète** | `[◀ Reset] [⏯] [Speed 0.5×···2×] [timecode simu]` communs 2D/3D. Timecode = `simulatedSeconds` déjà en métriques. | M | Haut |
| **B2** | **Status strip bas** | ✅ Création : HUD/title masqués ; strip = metrics home. Labo garde le HUD. Profiler drawer inchangé. | M | Haut |
| **B3** | **Inspecteur contextuel** | ✅ Inspecteur sélection + look rapide uniquement dans l’onglet **Sélection** (plus de bandeau fixe). En Création, une nouvelle sélection ouvre cet onglet. **Domaine + collision** y sont aussi (presets/fit/tailles ; activer/source/fill/slip/mouvement). | L | Très haut (perception) |
| **B7** | **Scène viewport** | ✅ Overlay gauche : bibliothèque d’effets (cartes + filtres Feu/Fumée, preview CSS), `+ Flamme` direct, primitives et imports dans `+ Objet`. Max 8. Pas un nouveau solveur. | M | Haut |
| **B4** | **Command palette enrichie** | ✅ Groupes visibles. Transport, presets, follow, vues debug. | M | Moyen |
| **B5** | **Thème densité** | Préférence `compact / comfortable` (espacement sliders, hauteur app bar). | S | Moyen |
| **B6** | **Onboarding 1ère visite** | Overlay 3 bulles : transport, catégories, Création vs Labo. Plus de prose permanente. | S | Moyen |

---

### Phase C — Caméra & viewport UX

| ID | Proposition | Détail | Effort | Impact |
|---|---|---|---|---|
| **C1** | **Overlay caméra minimal** | ✅ Pilule verre haut-gauche (A/B/C + follow + vol + capture). `?` dans la pilule bas. | S | Haut |
| **C6** | **Capsule zoom / undo** | ✅ Pilule centrée : undo/redo 3D, zoom 2D, Home. | S | Haut |
| **C2** | **Home framing intelligent** | ✅ `computeVolumeHomeCamera` + `syncCameraHomeEmitter` : bounds émetteur + domaine, pas de rebuild. | M | Haut |
| **C3** | **Bookmarks caméra** | ✅ 3 slots A/B/C (localStorage, 2D/3D). `1 2 3` pour y aller, `⇧` pour écraser. | S | Moyen |
| **C4** | **Gizmo léger** | ✅ Axes monde optionnels (X/Y/Z) au plancher du domaine, toggle Vue, défaut off. | S | Bas |
| **C5** | **Suivi caméra amélioré** | ✅ Dead-zone + amortissement par taille ; Vue : ancre **base** (défaut) ou **sommet du panache**. | M | Moyen |

*Déjà livré partiel :* cadrage 4K bas, ZQSD/WASD, follow opt-in, presets budget.

---

### Phase D — Rendu & look (qualité perçue / coût)

| ID | Proposition | Détail | Effort | Impact |
|---|---|---|---|---|
| **D1** | **Look A/B one-click** | ✅ Slots A/B + **⇄** / palette. Fingerprints CPU. PNG côte à côte hors tranche. | M | Haut |
| **D2** | **Preset « 60 Hz look » auto** | Un bouton qui applique Look d’abord + Safe + follow + denoise off + temporal on. | S | Haut |
| **D3** | **Adaptive ray / scale plus lisible** | ✅ Strip : `27→48` + mode hybrid quand le ray est throttlé. Détail au survol. | S | Moyen |
| **D4** | **Upscale / RCAS par défaut en Perf** | Scale bas + sharpen on pour netteté perçue sans coût ray. | S | Moyen |
| **D5** | **Empty-space / coarse** | Continuer majorants + early-out (déjà amorcé). Mesurer gains via profiler passes. | L | Haut perf |
| **D6** | **TRAA / TAA léger** | Si temporel afterImage insuffisant : jitter caméra + history (risque ghosting). Opt-in. | L | Moyen |
| **D7** | **Shadow budget séparé** | ✅ Toggle **Auto / Coupées / Forcées** (défaut Auto = profil). Slider steps ombre hors tranche. | S | Moyen |
| **D8** | **LUT / tone mapping simple** | ACES-like exposé 1 slider pour unifier look scènes. | M | Moyen |
| **D9** | **Export still HQ** | Pipeline capture HQ déjà là : wizard 3 clics (seed, steps, PNG). | S | Moyen |

**Honnêteté :** le look haute qualité restera cher tant que la grille + pression + ray sont élevés. Les presets **Look d’abord** + hybrid + empty-space sont le bon axe avant un rewrite sparse.

---

### Phase E — Fluide & « qualité simu vs look » (produit)

| ID | Proposition | Détail | Effort | Impact |
|---|---|---|---|---|
| **E1** | **Budget triad UI** | ✅ Création : curseur unique + extrémités Look/Physique. Labo garde presets + slider fidélité. | M | Très haut UX |
| **E2** | **Indicateur coût** | ✅ Strip + Qualité : pastille « GPU lourd / moyen / léger » estimée (grille × ray × pression × scale), non un SLA. | M | Moyen |
| **E3** | **Modes nommés** | ✅ Barre : Safe / Équil. / Réf. / Cinéma. « Perf » réservé au profiler (icône). Tooltips gardent Performance · 60 Hz. | S | Moyen |
| **E4** | **Ne pas mentir** | ✅ Strip : `55% / approx` (warn) si `simulationQuality < 1`. Titre : pas de physique exacte. | S | Confiance |

*Déjà livré partiel :* `simulationQuality`, presets Look/Équilibré/Physique, hybrid v3.

---

### Phase F — Planar 2D parité châssis

| ID | Proposition | Détail |
|---|---|---|
| **F1** | **Même transport app bar** | ✅ Pause, vitesse, reset et 60 Hz uniquement en barre. Panneau 2D : presets scène, plus de « Performance 2D » / « Vider le champ ». |
| **F2** | **Même status strip FPS/GPU** | ✅ Strip commun 2D/3D (FPS, GPU ms, grille live, crop UV). |
| **F3** | **Catégories 2D alignées** | ✅ Source / Vue / Fluide / Rendu / Solveur (Labo). |
| **F4** | **Moins de sliders lab en Création 2D** | ✅ Création : pas de combustion/dissipation DialKit, pas d’aspect/angle/arrondi obstacle, pas de vue diagnostic. Labo inchangé. |

---

### Phase G — Accessibilité & polish

| ID | Proposition |
|---|---|
| **G1** | ✅ Boutons-icône : `aria-label` + `data-tip` ; raccourcis V, 1–3, I, ⌘Z dans tooltip / `aria-keyshortcuts`. |
| **G2** | ✅ Focus ring : rail catégories + palette ⌘K en `focus-visible` (`--fl-accent`). Canvas idle inchangé. |
| **G3** | ✅ Notes / copy / empty states : `--fl-text-muted` au lieu du gris 40 %. Tone `ok` lisible. |
| **G4** | ✅ After-image GPU, damping orbit et easing de suivi coupés si `prefers-reduced-motion`. Document inchangé. |
| **G5** | ✅ Localisation : chrome non gelé sur des phrases FR (barre auto, selects `field-sizing`, ellipsis, DialKit logique) |

---

## 4. Priorisation recommandée (ordre d’exécution)

```text
A1 Transport unifié + vitesse en barre     ████████░░  impact max / risque bas
A2 Chrome panneau mince                    ███████░░░
A3 Notes → tooltips                        ██████░░░░
A5 Rail icône-only                         █████░░░░░
E1 Budget triad Look↔Physique              ████████░░  clarifie le fouilli qualité
C1 Overlay caméra minimal                  ██████░░░░
B2 Status strip                            ███████░░░
A4 Scinder Principal                       ██████░░░░
D2 Preset « 60 Hz look »                   █████░░░░░
B3 Inspecteur contextuel émetteur          ████████░░  plus gros chantier UI
D5 Empty-space / perf rendu                ███████░░░  moteur
… puis B1, D4, F*, G*
```

**À ne pas faire en même temps :** refonte UI + cut-cell mobile + port Slang.

---

## 5. Maquette textuelle cible (mode Création)

```text
┌ App bar ──────────────────────────────────────────────────────────┐
│ 🔥 Flame Lab │ 2D  3D │ ↶ ↷ │ ⏮ ⏯  0.5×━●━━2×  12.4s │ Perf Équil Réf │
│                                      Labo  📊  ⌘K                 │
├────┬───────────────────────────────────────────────┬──────────────┤
│ 🎬 │                                               │ Émetteur 01  │
│ 🔥 │              VIEWPORT                         │ ───────────  │
│ 💨 │         (HUD compact: FPS · GPU)              │ Débit  ···   │
│ 👁 │         cam: 🏠 ◎ follow  ✈ free              │ T°    ···   │
│ 🛡 │                                               │ Look  Doux…  │
│    │                                               │ [Budget ●──] │
├────┴───────────────────────────────────────────────┴──────────────┤
│ FPS 60 · GPU 8/18 ms · hybrid gpu-render · 64³ · simu 70 %       │
└───────────────────────────────────────────────────────────────────┘
```

Panneau droit : **sélection** d’abord, pas un manuel.

---

## 6. Métriques de succès (honnêtes)

| Métrique | Cible indicative |
|---|---|
| Clics pour pause / vitesse | 1 (barre), 0 dans panneau |
| Mots visibles en mode Création (panneau chrome) | −60 % vs aujourd’hui |
| Temps pour « jolie flamme 60 Hz » | ≤ 3 actions (preset + éventuellement budget) |
| Confusion Création vs Labo | 0 diagnostics GPU en Création |
| Perf | pas de régression typecheck / validate:project ; pas de readback/frame |

Pas de claim multi-GPU / Windows dans cette roadmap UX.

---

## 7. Anti-patterns à éviter

- Ajouter encore un panneau « aide » permanent.  
- Dupliquer Pause une 4ᵉ fois.  
- Transformer chaque note physique en modal bloquant.  
- Mixer redesign CSS global et changement hybrid/solver.  
- Icônes sans tooltip (accessibilité).  
- Présenter l’approx simu comme « meilleure physique ».

---

## 8. Liens

- Spec structurelle : [`UI_WORKBENCH_SPEC.md`](./UI_WORKBENCH_SPEC.md)  
- Perf / hybrid : [`OBSERVABILITY.md`](./OBSERVABILITY.md), [`PERFORMANCE_BUDGETS.md`](./PERFORMANCE_BUDGETS.md)  
- Look : [`VOLUME_RENDER_LOOK_SOTA.md`](./VOLUME_RENDER_LOOK_SOTA.md)  
- Bilan produit + priorisation : [`ROADMAP_PRODUCT.md`](./ROADMAP_PRODUCT.md)  
- Roadmap produit / gates : [`ROADMAP_ACTIVE.md`](./ROADMAP_ACTIVE.md)  

---

## 9. Première vague livrée (2026-08-11)

Implémenté dans le workbench :

1. **A1** — transport app bar : pause + **vitesse simu** 2D/3D + injection 3D.  
2. **A2–A3** — chrome panneau compact, prose réduite, tooltips, rail labels responsive.  
3. **E1** — curseur **Look ↔ Physique** (`budgetTriad`) + raccourcis.  
4. **C1** — overlay caméra 🏠 / follow / vol libre.  
5. **B2** — **status strip** bas (FPS, GPU, hybrid, grille, % simu).  

Vague 2 (2026-08-11) : **B1** reset + timecode, **B3** inspecteur sélection,
**D2** preset **60 Hz** en app bar.

Vague 3 (2026-08-11) : **B4** palette (vitesse, budget, 60 Hz, caméra follow),
**pastille coût GPU** heuristique, preset 60 Hz dans Principal, damping caméra
respecte `prefers-reduced-motion`.

Reste ouvert : D5 empty-space/perf moteur.
Phase F close. Phase G (a11y) close. Inspecteur solides/domaine close.

---

*Document vivant — les phases restantes restent des propositions.*
