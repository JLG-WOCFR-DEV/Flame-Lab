# Union booléenne des surfaces coplanaires — `0.6.6-alpha.3`

> Repère [C26](refonte/journal/C26.md), 19 octobre 2026 : version produit active
> **`0.7.0-alpha.1`**, après accord utilisateur. Le contenu legacy ci-dessous
> conserve ses versions, preuves et limites d’origine ; il ne qualifie pas
> le studio Flame Core v2.

## Objectif

Les fractions de faces géométriques ne doivent pas dépendre du nombre de triangles ni compter plusieurs fois deux surfaces coplanaires qui se recouvrent. Le constructeur actif utilise désormais :

```text
plane-contour-even-odd-boolean-union-shared-face-v2
```

Chaque face cartésienne mesure la région bloquée suivante :

```text
région des contours fermés, règle pair/impair
OR
union booléenne des polygones coplanaires
```

La combinaison logique est donc indépendante de l’orientation locale et évite le précédent schéma « somme signée puis clamp dans [0,1] ».

## Algorithme

Le module [`../src/volume/polygonBooleanArea.ts`](../src/volume/polygonBooleanArea.ts) utilise :

```text
clipping de chaque polygone contre le rectangle de face
→ segments 2D
→ événements X : sommets + intersections propres
→ décomposition en bandes verticales
→ intervalles Y entre frontières
→ test d’appartenance au milieu de chaque intervalle
→ intégration exacte de la longueur linéaire sur chaque bande
```

Méthode :

```text
vertical-decomposition-even-odd-or-union-v1
```

Pour des frontières polygonales linéaires simples, l’ordre des segments ne change pas entre deux événements X. La longueur de la section verticale est affine dans chaque bande ; son évaluation au milieu produit donc l’aire exacte à la tolérance numérique près.

Des chemins exacts évitent toutefois l’arrangement complet dans les cas fréquents : un seul contour, un seul polygone coplanaire, doublons canoniques, triangulation à intérieurs disjoints et inclusion dans un contour convexe. L’accumulateur par plan traite aussi directement les cellules à candidat unique, sans construire un objet de requête booléenne. Les cas ambigus ou concaves reviennent à la décomposition verticale générale.

## Métriques

Le runtime conserve notamment :

- nombre de faces ayant exécuté le calcul booléen ;
- segments et tests segment/segment ;
- intersections et bandes verticales ;
- faces contenant des recouvrements coplanaires ;
- aire de double comptage supprimée ;
- aire de recouvrement entre contours et polygones coplanaires ;
- différence par rapport à l’ancien accumulateur signé/clampé.

Un budget global limite les tests segment/segment. Son dépassement produit une erreur explicite et laisse le mécanisme de fallback du champ cut-cell prendre la décision de publication.

## Cas couverts par les tests

```bash
npm run polygon-boolean:behavior
npm run geometric-faces:behavior
```

Les tests couvrent :

- rectangles qui se recouvrent ;
- polygones dupliqués ;
- triangles croisés ;
- contour extérieur avec cavité pair/impair ;
- remplissage d’une cavité par un polygone coplanaire ;
- suppression du double comptage sur une face triangulée plusieurs fois ;
- limite de budget segment/segment.

## Coût CPU observé dans l’environnement de génération

La référence exacte est plus coûteuse que l’ancien accumulateur signé/clampé. Sur le cube décalé à douze triangles, trois répétitions CPU/Node donnent les médianes suivantes :

| Profil | Grille collision | Médiane |
|---|---:|---:|
| Safe | `40×40×80` | 42,89 ms |
| Balanced | `48×48×96` | 69,24 ms |
| Reference | `64×64×128` | 135,57 ms |
| High | `80×80×160` | 270,60 ms |

Le snapshot complet est conservé dans [`GEOMETRIC_FACE_BENCHMARK_GENERATION.json`](GEOMETRIC_FACE_BENCHMARK_GENERATION.json). Ces mesures ne représentent ni le Worker dans Chrome, ni l’upload Three.js, ni le coût GPU. Les chemins directs, la déduplication et la désactivation de la comparaison legacy sur les plans sans patch coplanaire ramènent le coût de la référence exacte dans une plage exploitable. Une future indexation spatiale reste pertinente pour les meshes beaucoup plus complexes.

## Limites

Cette amélioration constitue une union booléenne **2D par face**. Elle ne fournit pas :

- une union booléenne 3D générale de plusieurs meshes ;
- une réparation d’auto-intersections ;
- une preuve manifold ;
- une fusion conservative de petites cellules ;
- une conservation locale de masse, quantité de mouvement ou énergie.

Les triangles non finis, chaînes ouvertes et nœuds non-manifold continuent de rendre la référence géométrique non fiable et peuvent provoquer le fallback vers `sdf`.
