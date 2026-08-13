# Diagnostics de coupes Volume3D

## Objectif

Les coupes donnent un accès visuel direct aux champs 3D du solveur, aux imports et aux collisions avant l’ajout de chimie. Elles servent au débogage du transport, de la pression et des paramètres de rendu.

## Plans

| Axe | Image affichée | Coordonnée fixe |
|---|---|---|
| `XY` | largeur × hauteur | profondeur `Z` |
| `XZ` | largeur × profondeur | hauteur `Y` |
| `YZ` | hauteur × profondeur | largeur `X` |

`slicePosition` est normalisé dans `[0, 1]` et clampé légèrement à l’intérieur du volume pour éviter les artefacts de bord.

## Champs

| Vue | Convention |
|---|---|
| Densité | niveau de gris avec réponse exponentielle |
| Température | rampe noir → rouge → jaune → blanc |
| Âge | jeune cyan, ancien orange |
| Vitesse | direction dans RGB, intensité par norme |
| Pression | rouge positif, bleu négatif, sombre près de zéro |
| Divergence | rouge positif, bleu négatif |
| Curl | direction dans RGB, intensité par norme |
| Occupation solide | fraction solide, noir = fluide, blanc = solide |
| Distance solide | distance signée, intérieur/extérieur séparés |
| Normale solide | normale sortante encodée dans RGB, alpha = validité |

Le gain modifie seulement l’échelle d’affichage. La grille 16 × 16 est une superposition visuelle et n’affecte pas le solveur.

## Invariants

- aucune nouvelle texture 3D ;
- aucun `mapAsync()` applicatif ;
- aucun changement des valeurs simulées ;
- retour au rendu final sans reset ;
- pression lue depuis `pressureA`, valide car le nombre d’itérations est forcé pair ;
- divergence affichée avant projection, utile pour évaluer la source à corriger ;
- les vues solides échantillonnent les trois textures RGBA8 sans readback.

## Validation manuelle

1. lancer le profil Safe ;
2. ouvrir `Density / XZ / 50 %` ;
3. vérifier un panache montant centré sur l’émetteur ;
4. ouvrir `Temperature` et arrêter l’émission ;
5. vérifier que la température disparaît avant la densité ;
6. ouvrir `Velocity` et déplacer la théière ;
7. comparer `Pressure` et `Divergence` en changeant les itérations Jacobi ;
8. parcourir les trois axes ;
9. vérifier occupation, distance et normale dans les trois plans ;
10. exporter une capture PNG pour chaque famille de champs.
