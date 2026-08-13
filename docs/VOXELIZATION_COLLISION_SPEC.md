# Spécification de voxelisation et collision

**Statut :** tranche étendue dans `0.6.6-alpha.3`. Le système fournit une SDF euclidienne sur grille, des normales, des fractions SDF/cut-cell expérimentales, des outils de qualité géométrique, un cache de reconstruction et un premier obstacle rigide sélectionné par warp du champ de référence.

## Entrées

```text
triangle soup monde Float32
boîte du domaine monde
résolution collision
mode shell | closed
épaisseur de coque
bande de distance
source all | combustible | selected-emitter
fermeture morphologique 0..2
seuil de petite composante
```

## Construction

1. Conversion des triangles vers la grille collision.
2. Calcul des intervalles candidats.
3. Test triangle/AABB par Separating-axis theorem.
4. Dilatation optionnelle de la coque.
5. Fermeture morphologique 26-connexe optionnelle.
6. Flood-fill extérieur et remplissage intérieur optionnel.
7. Filtrage optionnel des petites composantes solides 6-connexes.
8. Analyse des composantes surface/intérieur et du risque de fuite.
9. Détection de la frontière 6-connexe.
10. Transformée de distance euclidienne séparable pondérée par `Δx²`, `Δy²`, `Δz²`.
11. Attribution du signe selon l’occupation.
12. Gradient par différences finies et normalisation.
13. Reconstruction d’une fraction solide lissée.
14. Packing de trois textures RGBA8.

## Extraction et cache

L’extraction world-space est coopérative et annulable. La requête complète est hashée par SHA-256. Un cache LRU de session peut restituer les trois champs avant la création du Worker. Toute option modifiant le résultat doit participer à la clé.

Le cache retourne des copies immuables et ne persiste pas les textures GPU.

## Champs produits

```text
solid-field RGBA8
R  occupation binaire
G  surface/frontière
B  distance signée bornée et remappée
A  fraction solide heuristique

solid-geometry RGBA8
RGB normale sortante encodée
A   validité de la normale
```

La distance est euclidienne relativement aux sites frontière de la grille. Elle n’est pas la distance analytique exacte à la surface triangulaire.

## Conditions solveur

### Advection

- push-out SDF le long de la normale ;
- fallback lorsque la correction reste dans le solide ;
- pondération par la fraction fluide.

### Pression

- flux de divergence atténués vers les voisins solides ;
- substitution de pression pondérée dans Jacobi ;
- suppression de la vitesse entrant dans la normale ;
- garde par axes pour les faces presque pleines ;
- contrôle de glissement.

### Scalaires

- densité, température et âge atténués par `1 - f_s` ;
- valeurs forcées à zéro dans une cellule presque pleine ;
- émissions atomiques supprimées dans le solide.

## Limites

```text
pas de cut-cell
pas de fractions ouvertes géométriques de faces
pas de conservation locale garantie
pas de plusieurs vitesses de paroi simultanées
pas de solides déformables ou animés continuellement ; un seul émetteur rigide sélectionné est expérimental
pas de SDF analytique triangle
pas de couplage thermique
fermeture morphologique susceptible de modifier la topologie
filtre susceptible de supprimer une petite pièce intentionnelle
risque de fuite seulement heuristique
```

Le champ alpha n’est pas une fraction volumique géométriquement exacte. Il doit rester présenté comme une reconstruction sous-voxel heuristique.

## Critères de validation runtime

- réduction du flux normal traversant un cube fermé ;
- normales orientées de manière cohérente dans les coupes ;
- pas de pénétration persistante macroscopique ;
- absence de publication d’un job Worker obsolète ;
- temps/mémoire documentés par profil ;
- cinquante reconstructions sans fuite ;
- stabilité dix minutes.


## Validation runtime associée

La mesure de flux normal, pénétration, fumée dans le solide, divergence et stress de reconstruction est décrite dans [`COLLISION_RUNTIME_VALIDATION.md`](COLLISION_RUNTIME_VALIDATION.md). Elle est ponctuelle et ne constitue pas une méthode cut-cell.

## Extension rigide mobile expérimentale

Le jalon `0.6.6-alpha.3` retire la limitation « pas de vitesse de paroi » pour un cas restreint : un seul émetteur sélectionné, translation/rotation et échelle uniforme constante. Le champ voxelisé reste statique dans son repère de référence, tandis que le solveur applique `reference-field-rigid-warp-moving-wall-v1` et une vitesse de paroi `v + omega × (x-c)`.

Les apertures mobiles sont reconstruites par `warped-sdf-face-fraction-v1`. Il ne s'agit pas de fractions géométriques de faces mobiles ni d'une SDF reconstruite continuellement.
