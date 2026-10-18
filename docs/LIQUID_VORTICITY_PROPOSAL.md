# Proposition — confinement de vorticité 2D dans le gaz

**Statut : étude, aucune force implémentée ou retenue.** La comparaison des
dispositions de source et la régression du déplacement gazeux sont maintenant
terminées ; la source centrale reste la référence, sans gain visuel démontré
pour les quatre sources. Voir les [résultats du 27 septembre](../artifacts/liquids/source-layout-2026-09-27/RESULTATS.md).
La prochaine étape de cette proposition est un oracle CPU indépendant des
stencils, avant une nouvelle modification GPU.

## Sources et portée

Fedkiw, Stam et Jensen introduisent une force dépendant du rotationnel pour
compenser visuellement une partie de la dissipation numérique sur grille
grossière. Leur équation 11 est `f = ε h (N × ω)`, avec
`N = ∇|ω| / |∇|ω||`. Ils utilisent des vitesses aux faces et des forces aux
centres. Leur modèle vise la fumée incompressible à densité constante ; son
analyse ne certifie pas notre mélange liquide/gaz ni nos frontières.
[Visual Simulation of Smoke, SIGGRAPH 2001, §3–4](https://physbam.stanford.edu/papers/stanford2001-01.pdf)
([page des auteurs](https://graphics.stanford.edu/papers/smoke/)).

Fire-X associe une grille gazeuse à des particules SPH liquides/solides.
Le confinement fait partie de son solveur ; les auteurs ajustent notamment
sa force selon les scènes. Leur tableau 3 expose des seuils de vitesse et
température et une amplitude configurable. Ces réglages ne donnent pas une
calibration directement applicable à notre domaine 2D. Leurs images combinent
mouvement, thermochimie et rendu : elles ne prouvent pas qu’un seul terme de
confinement produirait les mêmes structures ici.
[Fire-X, 2025, §3, §6.1.1 et tableau 3](https://helgewrede.github.io/firex/data/FireXExtinguishingFireWithStoichiometricHeatRelease.pdf).

Les choix numériques ci-dessous sont une **adaptation proposée pour ce
dépôt**, distincte des paramètres publiés. Aucun code tiers n’est copié.

## Contrat minimal proposé

- Mode `off` par défaut ; candidat versionné `gas-vorticity-bounded-v1`,
  uniquement `reactive-v1`, grille 64 × 48 et advection SL pour la première
  expérience. Ne pas combiner immédiatement avec MacCormack.
- Activation explicite en pause et reset complet ; paramètre de session
  visible dans snapshots et rapports, sans changement de scène sérialisée.
- Première paire bornée : `κ=0` contre `κ=1 s⁻¹`, plafond vectoriel
  `a_max=0,5 m/s²`. Ce sont des paramètres exploratoires, sans calibration
  physique ; pas de recherche automatique d’un résultat visuel favorable.
- Aucun bruit, champ de vitesse synthétique, modification de chimie ou
  modification du rendu dans cette tranche.

## Équations et unités

Conventions : x vers la droite, y vers le haut ; U et V en m/s sur MAC.
Pour une cellule `(i,j)` :

```text
uc(i,j) = [U(i,j) + U(i+1,j)] / 2
vc(i,j) = [V(i,j) + V(i,j+1)] / 2
ω(i,j) = [vc(i+1,j)−vc(i−1,j)]/(2 dx)
       − [uc(i,j+1)−uc(i,j−1)]/(2 dy)
η = ([|ω(i+1,j)|−|ω(i−1,j)|]/(2 dx),
     [|ω(i,j+1)|−|ω(i,j−1)|]/(2 dy))
N = η / max(|η|, η_floor)
a_raw = κ h ω (Ny, −Nx),  h=min(dx,dy)
a = a_raw * min(1, a_max/|a_raw|), avec branche a_raw=0 → a=0
```

`ω` est en s⁻¹ ; `η` et `η_floor` en m⁻¹·s⁻¹ ; N est sans dimension ;
**κ est en s⁻¹**, ce qui donne une accélération en m/s². Ne pas présenter
κ comme un coefficient sans unité. Proposition de régularisation fixe :
`η_floor=1e-3 m⁻¹·s⁻¹`, déclarée dans les résultats et à vérifier sur l’oracle.
Elle atténue les gradients proches de zéro sans normaliser leur bruit.
Rotation uniforme et translation doivent donner une accélération nulle.
Le signe `(Ny,−Nx)` vient de `N × (0,0,ω)` ; le tester sur vortex prescrit.

Le facteur h tend vers zéro pour des champs lisses à κ fixé. Cette propriété
formelle ne constitue pas une preuve de convergence des scènes, des masques
ou de notre algorithme complet. La grille proposée est carrée ; conserver
dx et dy dans les dérivées évite toutefois de coder des unités en cellules.

## MAC, obstacles et phases partagées

Calculer ω depuis **U0/V0 gelés**. Utiliser pour l’admissibilité les fractions
W1/F1 après `inject` et `th_prepare`, afin de tenir compte d’un versement
nouvellement accepté. Une cellule de stencil est admissible si elle est
dans le domaine, non solide et `αg=1−αW−αF ≥0,99`. Ce seuil est un masque
du modèle de force, jamais un seuil de nettoyage des fractions.

Le curl exige ses voisins centrés, leurs faces MAC libres et l'admissibilité
de toutes les cellules adjacentes aux faces lues : le carré 3 × 3 complet.
La force exige les cinq curls correspondants valides, donc un support de
21 cellules (carré 5 × 5 privé des quatre coins). Si ce support manque, force nulle ;
ne pas lire un curl nul artificiel pour construire le gradient à la limite
du masque. Ce stencil impose un halo d’exclusion pouvant atteindre deux
cellules autour des solides, interfaces et frontières externes. Aucun
échantillon hors domaine, ghost curl ou dérivée à travers une paroi.
Une valeur non finie fait échouer la transaction, elle ne devient pas zéro.

Pour réutiliser la convention des forces volumiques de `LiquidThermalForces` :
`F_i = ρ_air αg_i a_i`, en N/m³, avec `ρ_air=1,2 kg/m³`. Aux faces intérieures,
accélération normale `(F_L+F_R)/(ρ_L+ρ_R)`, avec les mêmes densités de mélange
que la projection. Appliquer seulement si les deux forces centrées sont
valides (chacune possède les cinq curls valides requis), sinon zéro ; la seule
admissibilité des deux cellules ne suffit pas. Faces bloquées et face
supérieure ouverte : contribution nulle.
Cela borne chaque composante par a_max puisque `ρ ≥ ρ_air`. La conversion
gaz/mélange réduit la force près du liquide ; elle ne crée pas deux vitesses.

**Risque principal :** la pression commune transmet une perturbation au
liquide même lorsque son accélération locale est masquée. Le stock peut
bouger, s’étaler ou s’évaporer autrement. Le confinement injecte du travail
mécanique ; le ledger thermique actuel ne mesure pas cette énergie cinétique.
Ne pas créditer artificiellement le chauffage ni prétendre conserver
l’énergie mécanique. En 2D, les structures obtenues ne résolvent pas les
mécanismes tridimensionnels d’étirement des vortex. Une symétrie initiale
exacte peut rester symétrique ; aucune promesse de langues de feu multiples.

## Placement, dt et transaction

Architecture actuelle : `beginStep → rate → freezeDt → inject → th_prepare
→ advectU/V → pressure → projectU/V → transport → validations → commit`.
Proposition : après `th_prepare`, calculer curl puis forces centrées ; après
`advectU/V`, ajouter les accélérations une seule fois à U1/V1, **avant**
pression/projection. Le champ U0/V0 reste inchangé jusqu’au commit. L’ajout
est séparé de l’advection et des forces existantes pour faciliter le probe.

Le plafond est connu avant `freezeDt`, même si le champ est calculé ensuite.
Pour `r=max(|U0|/dx+|V0|/dy)`, conserver d'abord la réserve existante de
versement : `r=max(r,0,5/dy)` lorsqu'une commande liquide active a un débit
et un support non nuls. Avec l’actuel budget d’accélération verticale
19,62 m/s², utiliser quand activé :

```text
A = 19,62/dy + a_max/dx + a_max/dy       [s⁻²]
dt = min(MAX_DT, 2*CFL_DT_TARGET / (r + sqrt(r²+4*A*CFL_DT_TARGET)))
```

C’est une borne conservative par composante, pas une preuve concernant
l’amplification locale après projection. Conserver cible actuelle 0,42,
contrôle strict projeté 0,45, budget PCG, contrôles de divergence et rollback
transactionnel ; aucun dt diminué après coup ni assouplissement de seuil.
Le calcul dt désactivé doit suivre exactement le chemin actuel. `κ=0` est
normalisé en `off` : aucun budget d'accélération supplémentaire, scratch ou
dispatch ; le contrôle à force nulle ne doit pas modifier dt. Une future
preuve GPU doit mesurer les événements de saturation du plafond.

## Budget et rollback

Au plus trois champs scratch f32 de stride existant : curl et deux composantes
de force centrée. À stride 3136 : `3×3136×4=37 632 octets` (36,75 KiB).
La validité du curl est recomputée par prédicat borné ; pas de sentinelle NaN.
Quatre dispatches supplémentaires : curl N, force N, ajout U, ajout V ;
à 64 threads/groupe : `48+48+49+49=194` groupes par sous-pas.
Ce budget compte les lancements, il ne mesure pas le temps GPU.

Un seul device, même slab sous sa limite d’allocation, aucun readback par
frame. Scratch et pipelines créés seulement pour l’option, détruits avec le
solveur. Diagnostics via snapshots/probes explicitement demandés. `off`
supprime force, scratch, dispatches et modification du budget dt ; vérifier
des champs et ledgers identiques à la référence après reset.

## Porte de décision et protocole suivant

1. **Accompli** : comparaison centrale/étalée à 5 s et correction de
   déplacement stabilisées ; source centrale retenue comme référence.
2. Si l’amortissement du mouvement reste une limitation observée, autoriser
   une tranche distincte : oracle CPU des stencils puis probe GPU du vrai
   kernel sur translation, rotation uniforme, vortex lisse, mur, interface,
   sommet ouvert et amplitudes déclenchant le plafond. Comparer forces,
   support, signe, dt et absence de mutation des inventaires.
3. Comparer off/κ=1 à temps simulé et énergie livrée égaux sur la source figée.
   Captures à temps réels documentés, série courte et prédéfinie ; interpolation
   des seuls scalaires. Mesurer enstrophie, vitesses, largeur des profils gaz,
   masse/position du fuel, brûlé, pertes/sorties, PCG, CFL et coût GPU.
4. Conserver les échecs, saturation fréquente, mouvement indésirable du fuel
   et absence de gain. Pas de critère de réussite « plus turbulent » ou
   « plus large ». Une appréciation visuelle ne remplace pas les contrôles.

La proposition est donc **techniquement envisageable, à éprouver d'abord
par un oracle CPU puis par le vrai kernel GPU**. Cette note résulte de lectures
du code et des publications seulement : aucune implémentation, compilation,
exécution, mesure GPU ou validation physique réalisée par son auteur.
