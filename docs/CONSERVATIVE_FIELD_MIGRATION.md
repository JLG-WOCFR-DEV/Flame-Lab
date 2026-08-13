# Migration conservatrice des champs Volume3D

## 1. Finalité

Le changement de profil modifie la grille voxel sans modifier nécessairement la taille physique du domaine. Le mode `conservative` vise à éviter la variation arbitraire de la masse intégrée de fumée provoquée par un simple nearest-neighbour.

La quantité suivie est :

\[
M_\rho = \sum_{i=1}^{N} \rho_i\,\Delta V_i,
\qquad
\Delta V = \frac{L_xL_yL_z}{N_xN_yN_z}
\]

Le terme *conservatif* s’applique seulement à cette masse intégrée globale de densité de fumée.

## 2. Canaux et politique de transfert

Les textures `rgba16float` sont interprétées comme suit :

```text
velocity.r/g/b  vitesse x/y/z
velocity.a      auxiliaire

dye.r           densité de fumée
dye.g           température visuelle
dye.b           âge du panache
dye.a           auxiliaire
```

### Densité

`dye.r` est transféré par un opérateur finite-volume séparable. Pour chaque axe, le code calcule la longueur de recouvrement physique entre cellule source et cellule cible. Le produit tensoriel des poids produit une moyenne de cellule cible.

```text
source cell averages
→ overlap stencil X
→ overlap stencil Y
→ overlap stencil Z
→ target cell averages
```

Les domaines source et cible sont supposés co-centrés. Les zones du domaine cible situées hors du domaine source reçoivent zéro avant correction globale.

### Vitesse, température et âge

Les autres canaux utilisent une interpolation trilineaire. Chaque valeur est bornée par le minimum et le maximum des huit voisins sources. Cette limitation évite la création d’un nouvel extremum par interpolation, mais ne rend pas le transfert conservatif.

## 3. Correction résiduelle de masse

Le remap finite-volume peut perdre de la masse si le domaine cible ne couvre pas le domaine source, et la quantification half-float introduit une erreur. Une correction résiduelle ajuste donc la densité cible avant l’encodage `rgba16float`.

1. calcul de la masse source ;
2. calcul de la masse cible avant correction ;
3. scaling positif ou redistribution dans la capacité disponible ;
4. maximum de douze itérations ;
5. densités non négatives ;
6. encodage half-float ;
7. nouvelle mesure de masse après quantification.

La borne supérieure est adaptative afin de rendre la masse représentable même lorsque le volume cible est plus petit. Elle peut dépasser le maximum source si la réduction du domaine l’exige.

## 4. Rapport produit

`VolumeFieldMigrationReport` contient :

```text
mode et algorithme
sourceGrid / targetGrid
sourceWorldSize / targetWorldSize
sourceSmokeMass
targetSmokeMassBeforeCorrection
targetSmokeMassAfterCorrection
relativeSmokeMassErrorBefore
relativeSmokeMassErrorAfter
min/max densité source/cible
min/max température source/cible
vitesse maximale source/cible
nombre d’échantillons bornés
nombre d’itérations de redistribution
```

Le rapport est exposé dans l’interface et dans le rapport runtime JSON schema 21.

## 5. Cas particuliers

### Même grille et même taille monde

Le mode produit une copie bit-exacte et le rapport utilise `mode: direct`.

### Même grille, taille monde différente

Le mode conservatif ne fait pas une copie directe. La densité est corrigée pour que l’intégrale tienne compte du nouveau volume physique.

### Masse source nulle

Toutes les densités cibles sont forcées à zéro.

### Champ invalide

Les valeurs non finies décodées sont remplacées par zéro. Les snapshots dont la grille, l’alignement ou la longueur sont incohérents sont rejetés avant le transfert.

## 6. Coût

Le transfert est actuellement exécuté côté CPU après un readback explicite déclenché par l’utilisateur. Il alloue des tableaux `Float32Array` intermédiaires pour les champs décodés et les passes séparables.

Conséquences :

- aucun coût par frame ;
- pause possible pendant une migration Reference ou High ;
- pic mémoire supérieur aux deux textures GPU capturées ;
- nécessité d’une baseline navigateur avant d’activer automatiquement High.

Une future variante pourra déplacer le remap vers un worker ou un compute pipeline dédié, mais elle devra conserver les mêmes métriques et cas de test.

## 7. Ce qui n’est pas conservé

Le mode ne garantit pas :

- la masse locale dans chaque sous-volume ;
- la quantité de mouvement ;
- l’énergie cinétique ;
- l’enthalpie ;
- la vorticité ;
- le spectre turbulent ;
- la topologie des fronts ;
- une équivalence CFD entre deux grilles.

La pression, la divergence, le curl-noise et les accumulateurs ne sont pas transférés.

## 8. Tests comportementaux

`npm run field-migration:behavior` vérifie :

- conversions half-float ;
- packing et alignement 256 octets ;
- nearest-neighbour bit-exact ;
- downsample et upsample conservatifs ;
- masse source et cible ;
- erreur après correction ;
- non-négativité ;
- bornes de température ;
- même grille avec changement de taille monde ;
- clone indépendant en mode direct ;
- rejet des snapshots incohérents.

## 9. Critère runtime à mesurer

Pour une promotion après baseline navigateur :

```text
erreur relative de masse après quantification < 0,5 %
aucune densité négative ou non finie
aucune erreur WebGPU lors du readback/upload
aucune croissance mémoire persistante après migrations répétées
coût CPU p95 documenté pour Safe/Balanced/Reference
High désactivé automatiquement si le budget mémoire est insuffisant
```

Le seuil de 0,5 % est un objectif d’ingénierie du produit, pas un seuil scientifique ou réglementaire.
