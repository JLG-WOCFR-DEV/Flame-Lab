# Spécification UI — Flame Lab Workbench

**Moment d’application :** après la baseline et la parité volumétrique.  
Cette refonte ne doit jamais être mélangée avec un changement de solveur.

## 1. Direction

Interface technique, dense et calme, centrée sur le viewport. Références fonctionnelles : outils de shader/3D, Figma pour la compacité et la hiérarchie, Inspector Three.js pour les diagnostics. Éviter les panneaux « démo » flottants qui recouvrent la scène.

Contraintes :

- Base UI pour les primitives accessibles ;
- StyleX pour les styles/tokens ;
- pas de Dockview ;
- dark et light ;
- pas de gradients décoratifs ;
- accent pastel jaune, sans vert ni violet comme couleur principale ;
- icônes prioritaires, texte contextuel ;
- le texte des outils peut disparaître quand ils sont inactifs ou quand l’espace manque ;
- menus translucides autorisés s’ils restent lisibles, sans blur excessif ;
- aucune ombre massive ou bordure brillante « IA ».

## 2. Anatomie

```text
┌───────────────────────────────────────────────────────────────┐
│ App bar : projet · backend · undo/redo · qualité · play       │
├─────┬───────────────────────────────────────────────┬─────────┤
│     │                                               │         │
│ A   │                 Viewport                      │ Context │
│ c   │                                               │ inspector
│ t   │                                               │         │
│ i   │                                               │         │
│ v   │                                               │         │
│ i   │                                               │         │
│ t   │                                               │         │
│ y   │                                               │         │
├─────┴───────────────────────────────────────────────┴─────────┤
│ Drawer : timeline / graphs / buffers / logs / profiler        │
├───────────────────────────────────────────────────────────────┤
│ Status : FPS/GPU ms · grid · memory · backend · warnings      │
└───────────────────────────────────────────────────────────────┘
```

## 3. App bar

À gauche :

- menu projet ;
- nom du preset/scène ;
- état dirty/save ;
- undo/redo ;
- backend `2D / 3D / LOD`.

Au centre :

- Play/Pause ;
- Step ;
- Reset ;
- simulation speed ;
- timecode.

À droite :

- quality profile ;
- diagnostic actif ;
- capture ;
- performance ;
- theme ;
- command palette ;
- fullscreen.

Les raccourcis clavier sont affichés dans les menus, pas en texte permanent sous chaque bouton.

## 4. Activity rail

Catégories, non panneaux simultanés :

1. **Scene** — objets, caméra, sol, environnement ;
2. **Emitters** — zones, débit, température, mouvement ;
3. **Simulation** — grille, timestep, advection, pression ;
4. **Combustion** — fuel/O₂/chaleur/suie quand disponibles ;
5. **Obstacles** — primitives, voxelisation, SDF ;
6. **Lighting** — volume, surface, shadow, tone mapping ;
7. **Render** — raymarch, denoise, bloom, resolution scale ;
8. **Diagnostics** — fields, slices, residuals, CFL ;
9. **Performance** — timings, memory, dispatches ;
10. **Presets** — bibliothèque, import/export.

Sur largeur réduite, rail icône seule. Le label apparaît sur hover/focus et pour l’élément actif.

## 5. Inspecteur contextuel

Largeur cible 280–360 px, redimensionnable avec bornes.

Organisation :

```text
header : sélection + breadcrumbs
summary : état, warning, coût
accordions :
  Basic
  Advanced
  Numerical
  Rendering
  Debug
footer :
  reset section
  copy/paste values
```

Règles :

- réglages essentiels visibles ;
- advanced replié ;
- sliders avec champ numérique éditable ;
- unités affichées ;
- limites et effets de recréation signalés ;
- bouton `Apply` uniquement pour les changements lourds ;
- les changements uniform-only sont live ;
- les valeurs hors profil produisent un warning, pas un silence.

## 6. Viewport toolbar

Petite barre en haut du viewport :

- orbit/pan/select/move ;
- gizmo local/world ;
- caméra ;
- overlay grid/bounds/slices ;
- diagnostic ;
- fit selection ;
- screenshot.

Le toast ne doit jamais apparaître sous un menu ou un panneau. Utiliser une zone dédiée au-dessus de la status bar ou sous l’app bar.

## 7. Drawer inférieur

Onglets :

- **Timeline** ;
- **Curves** ;
- **Profiler** ;
- **Fields** ;
- **Logs** ;
- **Shader** ;
- **Validation**.

Le drawer est fermé par défaut, mémorise sa hauteur et ne vole pas le focus canvas.

### Timeline

Après stabilisation des paramètres :

- ouverture par bouton ;
- animation courte ;
- auto-key global ;
- keyframes liées aux propriétés de l’inspecteur ;
- états visuels : non animé, animé, keyframe current, modifié ;
- simulation et animation restent deux horloges distinctes ;
- possibilité de bake/capture, pas de mélange implicite avec le fixed timestep.

## 8. Diagnostics

Un mode `Debug workspace` remplace l’inspecteur par :

```text
left  : liste fields/passes
center: viewport ou slice
right : paramètres du diagnostic
bottom: métriques/histogrammes/logs
```

Diagnostics minimum :

- velocity ;
- density/smoke ;
- temperature ;
- age ;
- pressure ;
- divergence ;
- curl ;
- obstacles/SDF ;
- CFL ;
- source samples ;
- memory resources ;
- pass timing.

Le diagnostic est un état sérialisable du workspace, pas une modification du solveur.

## 9. Performance panel

Afficher :

- frame CPU ;
- frame GPU si timestamp query ;
- simulation GPU ;
- render volume GPU ;
- post GPU ;
- p50/p95/p99 ;
- dispatch count ;
- substeps ;
- grid/voxels ;
- memory estimated ;
- browser/GPU ;
- quality profile.

Si la mesure GPU est indisponible, afficher clairement `CPU submission proxy`.

## 10. Paramètres et contextualité

Chaque propriété possède des métadonnées :

```ts
interface ParameterDescriptor {
  id: string;
  label: string;
  group: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  changeCost: "uniform" | "pipeline" | "resource" | "restart";
  advanced?: boolean;
  backend: "common" | "planar-2d" | "volume-3d";
  description: string;
}
```

La même source alimente inspecteur, command palette, preset validation et documentation.

## 11. Design tokens

Tokens fonctionnels, sans hardcode de couleur dans chaque composant :

```text
--surface-canvas
--surface-panel
--surface-elevated
--surface-hover
--border-subtle
--border-strong
--text-primary
--text-secondary
--text-muted
--accent
--accent-hover
--warning
--danger
--success
--focus-ring
```

L’accent pastel jaune doit conserver un contraste suffisant dans les deux thèmes. Les champs scientifiques utilisent des palettes de diagnostic séparées et légendées ; ils ne reprennent pas l’accent UI.

## 12. Raccourcis proposés

| Action | Raccourci |
|---|---|
| Play/Pause | `Space` |
| Step | `.` |
| Reset | `Shift+R` |
| Backend switcher | `B` |
| Diagnostics | `D` |
| Profiler | `P` |
| Timeline | `T` |
| Command palette | `Ctrl/Cmd+K` |
| Fit selection | `F` |
| Fullscreen viewport | `Shift+F` |
| Hide UI | `Tab` |
| Screenshot | `Ctrl/Cmd+Shift+S` |

Ne pas intercepter un raccourci quand un champ texte est actif, sauf Escape.

## 13. Responsive

Desktop d’abord.

- ≥ 1280 px : rail + inspecteur + drawer ;
- 900–1279 px : rail icône, inspecteur overlay temporaire ;
- < 900 px : profil viewer/présentation, contrôles essentiels ;
- mobile : backend `Safe`, pas de workbench complète dans le premier scope.

## 14. Accessibilité

- navigation clavier ;
- focus visible ;
- labels accessibles pour icônes ;
- contrastes ;
- sliders contrôlables au clavier ;
- valeurs non communiquées uniquement par couleur ;
- réduction des animations selon préférence système ;
- tooltips non indispensables pour comprendre l’état.

## 15. Definition of Done UI

- aucun changement de physique ;
- viewport ne saute pas pendant les interactions ;
- sliders ne déclenchent pas de recréation lourde en continu ;
- panneaux mémorisent leur état ;
- dark/light ;
- tests clavier ;
- aucun toast masqué ;
- pas de gradient décoratif ;
- pas de Dockview ;
- diagnostics toujours accessibles ;
- coût d’un paramètre visible ;
- React Profiler sans re-render global par frame.
