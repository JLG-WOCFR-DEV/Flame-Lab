# Terminologie produit et scientifique

Ce glossaire évite les affirmations excessives dans l’UI, la documentation, les commits et les démonstrations.

| Terme recommandé | Définition dans Flame Lab | À ne pas confondre avec |
|---|---|---|
| **Émission** | injection de densité, température, vitesse ou espèce depuis une source | combustion du solide |
| **Arrêt d’émission** | la source n’injecte plus de nouveaux champs | extinction physique |
| **Flamme visuelle** | émission lumineuse calculée depuis température/dye/réaction | mesure spectrale réelle |
| **Fumée** | densité/soot ou scalaire visuel advecté | modèle complet d’aérosols |
| **Dye** | champ compact upstream `densité/température/âge` | mélange chimique multi-espèces |
| **Température réduite** | variable normalisée/calibrée visuellement | kelvins |
| **Fuel** | fraction/quantité de combustible modélisée explicitement | simple densité de fumée |
| **Oxygène** | fraction d’oxydant explicite | air implicite infini |
| **Produits** | espèces ou variable de progrès issues de réaction | fumée seule |
| **Suie** | champ de particules carbonées modélisé | alpha noir arbitraire |
| **Pyrolyse** | conversion thermique d’un solide en gaz combustibles | émission manuelle |
| **Ignition** | transition causale vers une réaction/pyrolyse | bouton Play |
| **Extinction physique** | arrêt de réaction par causalité simulée | température émetteur réglée à zéro |
| **Refroidissement** | perte d’énergie/enthalpie/température | simple fade alpha |
| **Vapeur** | eau vaporisée par bilan thermique | fumée blanche décorative |
| **Incompressible** | contrainte `∇·u = 0` | low-Mach avec dilatation thermique |
| **Low-Mach** | acoustique filtrée, densité/thermodynamique couplées, divergence source | Boussinesq constant-density |
| **Boussinesq** | densité constante sauf force de flottabilité approchée | densité variable complète |
| **Projection** | correction de vitesse par pression | solveur de combustion |
| **Jacobi** | itération locale de pression | garantie de convergence suffisante |
| **Multigrille** | hiérarchie de niveaux pour accélérer le solveur | AMR/sparse grid |
| **BFECC** | correction aller-retour de l’advection | transport strictement conservatif |
| **CFL** | contrainte liée vitesse/pas/grille | preuve de stabilité chimique |
| **SDF** | distance signée à une surface | voxelisation exacte |
| **Voxelisation** | conversion d’une géométrie vers une grille d’occupation | SDF précis |
| **Ray marching** | intégration discrète le long d’un rayon | path tracing volumétrique complet |
| **Beer–Lambert** | transmittance exponentielle selon épaisseur optique | multi-scattering exact |
| **Denoise** | filtrage du rendu volumétrique | amélioration de la simulation |
| **VFX** | résultat visuel interactif | prédiction réglementaire |
| **Validation qualitative** | comparaison de forme/comportement | erreur quantitative mesurée |
| **Validation quantitative** | métriques contre cas/référence | simple ressemblance |
| **Research-grade** | instrumenté, reproductible et comparé | certifié sécurité incendie |
| **Temps réel** | respecte un budget sur une configuration spécifiée | 60 FPS universel |

## Labels UI obligatoires

### Upstream/parité

Utiliser :

```text
Start emission
Stop emission
Smoke lifespan
Fire visual lifespan
Reduced temperature
Visual density
```

Éviter :

```text
Ignite material
Extinguish fire
Physical temperature
Oxygen starvation
```

tant que ces mécanismes n’existent pas.

### Futur modèle réactif

Les labels `Ignite`, `Extinguish`, `Fuel`, `O₂`, `Water cooling` deviennent acceptables seulement si :

- le champ existe ;
- la causalité est simulée ;
- un diagnostic permet de l’observer ;
- le modèle et ses limites sont documentés.

## Niveaux de revendication

### Niveau V0 — procédural

« Effet de flamme procédural ».

### Niveau V1 — fluide visuel

« Simulation de fluide temps réel avec feu/fumée visuels ».

### Niveau V2 — réaction réduite

« Modèle réactif réduit avec fuel/oxydant/chaleur ».

### Niveau V3 — thermochimie tabulée

« Modèle low-Mach/tabulé comparé à des cas de référence ».

### Niveau V4 — validation spécifique

« Validé sur les cas X/Y dans les tolérances publiées ».

Ne jamais passer directement de V1 à « simulateur incendie scientifique ».

## Commit/PR language

Préférer :

- `add emission shutdown control`
- `persist smoke after temperature injection stops`
- `add reduced fuel/O2 reaction`
- `measure post-projection divergence`

Éviter :

- `realistic fire physics`
- `true extinction`
- `scientifically accurate`
- `production ready`

sans preuve associée.
