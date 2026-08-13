# Modèle numérique du jalon 0.3

## 1. Convention de grille MAC

Les scalaires et la pression sont stockés au centre des cellules :

```text
q(i,j), p(i,j) à (i + 1/2, j + 1/2)
```

La vitesse horizontale est stockée sur les faces verticales :

```text
u(i,j) à (i, j + 1/2),  i = 0…W
```

La vitesse verticale est stockée sur les faces horizontales :

```text
v(i,j) à (i + 1/2, j),  j = 0…H
```

Cette topologie place naturellement divergence et gradient de pression sur des
positions compatibles et supprime le principal découplage pair/impair de la
grille collocée du jalon 0.2.

## 2. Interpolation de la vitesse

Pour suivre une caractéristique en un point arbitraire `x`, `u` et `v` sont
interpolés séparément en tenant compte de leur décalage :

```text
u(x) = bilerp(U, x - (0, 1/2))
v(x) = bilerp(V, x - (1/2, 0))
```

Les interpolations utilisent quatre `textureLoad()` et ne dépendent pas du
filtrage matériel.

## 3. Advection BFECC bornée

Pour chaque champ `q` :

```text
q_f = A(+dt, qⁿ)
q_b = A(-dt, q_f)
q_c = qⁿ + 1/2 · (qⁿ - q_b)
qⁿ⁺¹ = A(+dt, q_c)
```

La dernière valeur est bornée par le minimum et le maximum des quatre cellules
sources entourant le point rétrotracé. Ce limiteur empêche l’essentiel des
sur-oscillations introduites par la correction d’erreur.

La vitesse reçoit ensuite une dissipation exponentielle et un plafond absolu.
Les scalaires sont maintenus dans leurs domaines physiques simplifiés : fuel et
température positifs, suie et oxygène dans `[0,1]`.

BFECC reste semi-lagrangien et non conservatif. Le terme « borné » ne signifie
pas conservation exacte de masse.

## 4. Contrôle CFL GPU

Le maximum de la norme de vitesse au centre des cellules est calculé par blocs
`4 × 4`, puis réduit hiérarchiquement :

```text
768² → 192² → 48² → 12² → 3² → 1²
```

Les kernels temporels lisent le texel final :

```text
s = min(1, CFL_cible / max(v_max · dt_demandé, ε))
dt_effectif = s · dt_demandé
```

Le CPU ne lit pas `v_max`. Le temps affiché reste fondé sur le pas demandé :
quand `s < 1`, la solution évolue donc plus lentement que l’horloge affichée.
Une intégration temporelle strictement conservative du temps nécessiterait soit
un readback, soit un ordonnanceur entièrement GPU plus complexe.

## 5. Obstacles SDF

Un SDF analytique est généré à chaque niveau multigrille. Une valeur négative
indique un solide. Les formes disponibles sont :

- disque ;
- boîte arrondie et orientée ;
- paire de piliers orientés.

Une face MAC est bloquée lorsqu’elle sépare une cellule solide d’une cellule
fluide ou deux cellules dont l’une est solide. Sa vitesse normale est alors mise
à zéro. Les scalaires à l’intérieur du solide sont remplacés par l’état ambiant.

Ce traitement est une frontière immergée binaire. Il n’utilise pas encore de
fraction de volume ni de fraction ouverte de face.

## 6. Rotationnel, confinement et flottabilité

Le rotationnel est évalué au centre :

```text
ω = ∂v/∂x - ∂u/∂y
```

Le confinement utilise le gradient normalisé de `|ω|` :

```text
N = ∇|ω| / max(|∇|ω||, ε)
f_conf = ε_vort · (N_y, -N_x) · ω
```

La flottabilité verticale est approximée par :

```text
f_y = β · max(T - T_amb, 0) - poids_suie
```

Les forces sont appliquées aux faces, puis projetées.

## 7. Divergence MAC

Pour une cellule `(i,j)` :

```text
b(i,j) = u(i+1,j) - u(i,j) + v(i,j+1) - v(i,j)
```

Les vitesses sont exprimées en cellules par seconde et le pas spatial du niveau
de base vaut une cellule.

## 8. Projection multigrille

Le solveur approxime :

```text
∇²p = b
uⁿ⁺¹ = u* - ∇p
```

La hiérarchie est :

```text
L0 512 × 512
L1 256 × 256
L2 128 × 128
L3  64 ×  64
L4  32 ×  32
L5  16 ×  16
L6   8 ×   8
```

Un cycle V exécute :

1. lissages Jacobi pondérés sur le niveau fin ;
2. calcul du résidu `r = b - A p` ;
3. restriction moyenne du résidu ;
4. remise à zéro de la correction grossière ;
5. résolution approchée au niveau le plus grossier ;
6. prolongation bilinéaire de la correction ;
7. post-lissages lors de la remontée.

Le pas spatial du niveau `l` est `h_l = W₀ / W_l`, utilisé dans l’opérateur de
Laplacien. Les voisins solides sont exclus, ce qui approxime une condition de
Neumann nulle sur les parois. Le haut du domaine fixe `p = 0` et joue le rôle de
sortie ouverte ; les autres bords sont fermés.

## 9. Scalaires et réaction

Le vecteur scalaire est :

```text
(fuel, temperature, soot, oxygen)
```

La réaction locale consomme le réactif limitant après un seuil d’allumage lissé :

```text
available = min(fuel, O₂)
reacted = available · [1 - exp(-k · ignition(T) · dt)]
```

La température augmente avec le dégagement thermique. Le refroidissement
combine un terme linéaire et une approximation radiative en `T⁴`. Le rendement
de suie augmente avec la richesse locale, puis la suie est oxydée en fonction de
la température et de l’oxygène.

Ce modèle vise la stabilité et la contrôlabilité visuelle. Il ne représente pas
une cinétique chimique détaillée.

## 10. Limites numériques prioritaires

Les prochains changements structurants sont :

- densité variable et source de divergence low-Mach ;
- Poisson à coefficient variable ;
- fractions de faces pour les obstacles ;
- advection conservative des espèces ;
- intégration temporelle dont l’horloge suit exactement le clamp CFL ;
- critères de convergence mesurés plutôt que nombre fixe de cycles V.
