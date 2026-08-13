# Plan de validation numérique et physique

## 1. Portée

Le projet possède deux trajectoires :

- `Planar2D` : laboratoire numérique évoluant vers low-Mach ;
- `Volume3D` : moteur VFX volumétrique, puis modèle physique réduit.

Les validations ne sont pas interchangeables.

## 2. Planar2D — avant low-Mach

### P2D-01 Advection

- translation d’une gaussienne ;
- rotation solide ;
- erreur L1/L2 ;
- extrema et positivité ;
- comparaison semi-lagrangienne/BFECC.

### P2D-02 Projection MAC

- champ synthétique ;
- L2/L∞ divergence avant/après ;
- décroissance du résidu par cycle ;
- sensibilité aux frontières.

### P2D-03 Multigrille

- Poisson à solution manufacturée ;
- facteur de convergence ;
- comparaison Jacobi ;
- niveaux impairs/limites.

### P2D-04 CFL

- vitesse connue ;
- `dt_effectif` attendu ;
- absence de NaN ;
- comportement en réduction extrême.

### P2D-05 Obstacles

- flux normal ;
- obstacle fin ;
- SDF mobile ;
- cellules solides ;
- artefacts de frontière.

## 3. Planar2D — low-Mach futur

- conservation masse/espèces ;
- somme des fractions ;
- équation d’état ;
- source de divergence thermodynamique ;
- Poisson à coefficient variable ;
- flamme 1D Cantera ;
- contre-courant/extinction ;
- raffinement de grille.

## 4. Volume3D — parité VFX

Au début :

- parité de passes ;
- stabilité ;
- temps de vie feu/fumée ;
- pression visuelle ;
- conservation qualitative du volume ;
- comportement au déplacement de l’émetteur.

Ne pas revendiquer combustion, O₂ ou extinction physique à ce stade.

## 5. Volume3D — collisions

- flux à travers un solide ;
- occupation/SDF ;
- obstacle fermé/concave/fin ;
- convergence avec résolution ;
- mouvement lent/rapide ;
- conservation autour des frontières.

## 6. Volume3D — combustion réduite

### Cas initiaux

1. jet de fuel stationnaire ;
2. manque d’O₂ ;
3. épuisement du fuel de surface ;
4. obstacle froid ;
5. refroidissement par eau simplifiée.

### Grandeurs

- masses fuel/O₂/produits ;
- température/enthalpie ;
- chaleur libérée ;
- suie ;
- taux de pyrolyse ;
- temps d’extinction ;
- vapeur créée.

## 7. Références externes

### Cantera

- vitesse de flamme ;
- température adiabatique ;
- profils 1D ;
- counterflow et strain d’extinction.

### FDS/PeleLMeX

- panache ;
- jet/pool fire ;
- obstacle ;
- fumée/chaleur ;
- tendance avec résolution.

Les fichiers d’entrée, versions et hypothèses sont archivés avec chaque comparaison.

## 8. Claims

| Niveau | Formulation autorisée |
|---|---|
| Visuel | « rendu volumétrique temps réel » |
| Physique réduite | « modèle de combustion simplifié/physiquement inspiré » |
| Validé sur cas | « comparé à X sur les cas Y avec erreurs Z » |
| Réglementaire | interdit sans démarche spécifique extérieure au projet |

## 9. Definition of Done d’un nouveau modèle

- équations documentées ;
- unités et normalisation ;
- invariants ;
- cas manufacturé ou référence ;
- convergence/résidu ;
- performance ;
- limites ;
- diagnostic ;
- régression ;
- langage produit exact.
