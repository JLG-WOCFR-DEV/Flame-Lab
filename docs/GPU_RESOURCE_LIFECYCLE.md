# Lifecycle des ressources GPU

## 1. Objectif

Éviter les trois classes de défauts les plus probables : ressources créées sur des devices différents, fuites lors des resets/resizes, et bind groups devenus invalides après recréation de textures.

## 2. Registre de ressources obligatoire

Chaque backend maintient un registre interne au moins équivalent à :

```ts
interface GpuResourceRecord {
  id: string;
  type: "texture" | "buffer" | "pipeline" | "bind-group" | "sampler" | "query-set";
  owner: string;
  label: string;
  estimatedBytes?: number;
  createdAtFrame: number;
  generation: number;
  destroyed: boolean;
}
```

Le registre peut être compilé hors production, mais les labels WebGPU doivent rester explicites.

## 3. Générations atomiques

Pour une recréation lourde :

```text
resources generation N active
→ allocate generation N+1
→ compile/create required pipelines and bind groups
→ validate N+1
→ swap active pointer
→ destroy generation N
```

En cas d’échec, conserver N. Ne jamais détruire l’ancienne génération avant que la nouvelle soit utilisable.

## 4. Ordre de destruction

Ordre général recommandé :

1. arrêter la boucle et empêcher de nouveaux encodages ;
2. attendre/annuler les opérations lifecycle ;
3. détacher la texture du matériau Three.js ;
4. disposer render pipeline, post-processing et matériaux ;
5. libérer bind groups/pipelines par suppression de références ;
6. appeler `destroy()` sur buffers et textures propriétaires ;
7. disposer géométries, contrôles et objets Three.js ;
8. disposer le renderer seulement si le viewport entier disparaît ;
9. détruire le device uniquement si aucun consommateur ne reste ;
10. Planar2D : au unmount, `queue.onSubmittedWorkDone()` puis `device.destroy()` (pas de destroy synchrone pendant un encode en vol).

WebGPU ne fournit pas `destroy()` pour tous les objets. « Libérer » signifie parfois supprimer toute référence et laisser le GC gérer l’objet wrapper, tout en détruisant explicitement les buffers/textures qui le permettent.

## 5. Resize du viewport

Le resize du canvas ne doit pas recréer la grille de simulation si seule la taille CSS/DPR change. Distinguer :

- **viewport resize** : caméra, renderer, render targets écran ;
- **render resolution change** : targets de post-processing ;
- **simulation grid change** : textures/champs/pressure hierarchy ;
- **quality profile change** : combinaison contrôlée des trois.

## 6. Reset

Un reset normal remet les champs à zéro ou à l’état ambiant sans recréer les pipelines. Prévoir un compute pass de clear/initialize pour les volumes. Une recréation totale n’est utilisée qu’en cas de changement de format, dimensions ou incompatibilité.

## 7. Bind group invalidation

Tout bind group qui référence une texture/buffer recréé devient obsolète. La génération de ressource doit être portée par les caches :

```text
cache key = pipeline id + resource generation + sampler profile
```

Ne pas réutiliser un bind group de génération N avec une texture de génération N+1.

## 8. Device lost

À la résolution de `device.lost` :

1. figer l’UI et afficher l’état exact ;
2. arrêter toutes les soumissions ;
3. invalider les backends et ressources ;
4. conserver uniquement l’état sérialisable CPU ;
5. tenter une reconstruction explicite après action utilisateur ;
6. recréer adapter/device/renderer/backend ;
7. restaurer preset et assets ;
8. ne pas prétendre reprendre les champs GPU non lus.

Un device lost n’est pas un simple reset de texture.

## 9. Three.js et ressources externes

- Une texture native partagée doit appartenir au même `GPUDevice` que le backend Three.js.
- Documenter l’API publique utilisée pour envelopper ou échantillonner la ressource.
- Éviter d’accéder aux maps/caches internes du renderer.
- Si une API Three.js privée devient inévitable, isoler l’accès dans un adaptateur unique avec test de version et fallback.
- Lors de la destruction, supprimer d’abord la référence du matériau/node avant de détruire la texture native.

## 10. Budgets d’allocation

Les grosses textures 3D sont allouées lors de :

- initialisation ;
- changement de profil ;
- changement de dimensions ;
- changement de format ;
- récupération après device lost.

Elles ne doivent jamais être créées dans `frame()`, `step()` ou une callback de slider continue sans debounce/commit.

## 11. Tests lifecycle minimum

| Test | Séquence | Succès |
|---|---|---|
| L-01 | init → 300 frames → dispose | aucune erreur GPU |
| L-02 | 50 resets | mémoire stabilisée |
| L-03 | 20 viewport resizes | rendu correct |
| L-04 | 10 grid/quality changes | générations propres |
| L-05 | 20 switches 2D↔3D | aucune texture orpheline évidente |
| L-06 | montage/démontage React Strict Mode | pas de double init non géré |
| L-07 | tab hidden 60 s → reprise | accumulateur borné |
| L-08 | device lost path | état UI et reconstruction contrôlés |

## 12. Logging développeur

En mode debug, chaque allocation lourde produit une ligne structurée :

```json
{
  "event": "gpu-resource-create",
  "backend": "volume-3d",
  "generation": 4,
  "label": "velocity-a",
  "format": "rgba16float",
  "size": [100, 100, 200],
  "estimatedBytes": 16000000
}
```

Ne pas loguer chaque dispatch par défaut ; agréger les passes par frame ou capture de profil.
