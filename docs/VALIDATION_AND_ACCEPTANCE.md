# Validation et critères d’acceptation — Flame Lab

Le projet distingue cinq niveaux de validation. Un jalon ne doit pas être décrit avec un niveau supérieur à celui réellement atteint.

## 1. Niveaux de validation

### Niveau A — statique

- parsing JSON ;
- syntaxe scripts ;
- typecheck ;
- structure shaders ;
- contrats de bindings ;
- recherche de readback ;
- manifeste/checksums.

### Niveau B — création GPU

- adapter/device ;
- limites/features ;
- compilation WGSL ;
- création pipelines ;
- error scopes ;
- textures/buffers ;
- `device.lost`.

### Niveau C — numérique runtime

- champs non NaN/Inf ;
- bornes scalaires ;
- réduction CFL ;
- résidu pression ;
- divergence ;
- conservation ;
- convergence ;
- stabilité longue.

### Niveau D — visuel

- morphologie ;
- fumée ;
- ombres ;
- banding ;
- temporal stability ;
- HDR/tone mapping ;
- arrêt d’émission + fumée persistante ;
- intégration scène.

### Niveau E — physique

- Cantera ;
- FDS/PeleLMeX ;
- hauteur/fréquence de flamme ;
- température ;
- vitesse de flamme ;
- extinction ;
- masse/énergie.

Le projet courant est essentiellement au niveau A statique. L’architecture de niveau B existe, mais son exécution n’a pas été prouvée dans l’environnement de génération.

---

## 2. Baseline v0.3

### Matrice minimum

| Plateforme | Navigateur | Statut requis |
|---|---|---|
| Windows + GPU principal | Chrome ou Edge stable | obligatoire |
| macOS Apple Silicon | Safari stable | obligatoire avant release publique |
| Windows/Linux/macOS | Firefox avec WebGPU disponible | recommandé |

Consigner : GPU, pilote, OS, navigateur, résolution, DPR, mode énergie et alimentation secteur/batterie.

### Cas v0.3

1. Bougie sans obstacle.
2. Torche.
3. Flamme sous vent.
4. Disque.
5. Déflecteur.
6. Piliers.
7. Vent positif et négatif.
8. CFL bas avec injection élevée.
9. 1 versus 3 cycles V.
10. Pause et diagnostics.
11. Reset répété.
12. Resize.
13. Démontage/remontage composant.

### Mesures

- FPS et frame time ;
- temps CPU ;
- temps GPU si timestamp queries disponibles ;
- dispatches ;
- mémoire approximative ;
- erreurs console/validation ;
- apparition de NaN ou flicker ;
- divergence visuelle et, plus tard, normée.

### Critères baseline

- build reproductible ;
- aucun shader refusé ;
- aucun message de validation GPU non expliqué ;
- rendu non noir ;
- diagnostics fonctionnels ;
- reset déterministe qualitativement ;
- aucune fuite évidente sur vingt resets ;
- les limitations sont consignées.

---

## 3. Parité volumétrique A1

### Fonctionnel

- mode 3D accessible sans casser le 2D ;
- scène, caméra, théière et volume ;
- orbit/drag selon upstream ;
- simulation on/off ;
- densité et température ;
- durée feu/fumée ;
- turbulence/flottabilité ;
- pression ;
- raymarch steps ;
- render resolution ;
- denoise ;
- bloom ;
- exposition ;
- Inspector/diagnostics.

### Comportement d’arrêt

1. démarrer avec température > 0 ;
2. laisser le volume se remplir ;
3. mettre la température à 0 ;
4. vérifier disparition rapide de la flamme ;
5. vérifier persistance puis dissipation de la fumée ;
6. confirmer que l’UI indique « arrêt d’émission » ;
7. ne pas revendiquer d’extinction physique.

### Visuel

- captures avec mêmes paramètres upstream ;
- comparaison côte à côte ;
- pas de clipping grossier ;
- volume stable au mouvement caméra ;
- ombre et lumière cohérentes ;
- pas de changement involontaire de colorimétrie.

### Performance

Toujours rapporter :

```text
GPU / navigateur
résolution 3D
nombre de voxels
formats des textures
itérations de pression
raymarch steps
resolution scale
DPR
bloom/denoise
FPS et temps GPU
```

### Lifecycle

- switch 2D → 3D → 2D répété 20 fois ;
- reset 20 fois ;
- resize ;
- démontage React ;
- absence de croissance mémoire continue ;
- textures 3D et render targets disposés ;
- pas de double boucle d’animation.

---

## 4. Modularisation A2

### Test de non-régression

- capture de référence A1 ;
- mêmes paramètres et caméra ;
- image diff ;
- profil de ressources ;
- même nombre de passes intentionnel ;
- aucun nouveau warning.

### Ownership

Chaque module doit documenter :

- ressources créées ;
- ressources empruntées ;
- ordre d’initialisation ;
- ordre de destruction ;
- comportement au resize ;
- comportement au reset ;
- dépendance au renderer/device.

---

## 5. Émetteur générique A3

Tests :

- même objet avec trois tessellations différentes ;
- débit total comparable ;
- transformation non uniforme ;
- mesh animé si supporté ;
- matériau sélectionné ;
- plusieurs émetteurs ;
- objet hors volume ;
- émetteur partiellement hors volume ;
- triangle dégénéré ;
- modèle sans normales/UV.

Critère central : le débit dépend de la surface, du masque et des paramètres, pas du nombre brut de sommets.

---

## 6. Collisions A4

Tests :

- sphère statique ;
- boîte ;
- obstacle fin ;
- théière ;
- concavité ;
- obstacle mobile lent ;
- obstacle mobile rapide ;
- contact émetteur/obstacle ;
- diagnostic SDF/voxels ;
- reset après déplacement.

Critères :

- pas de pénétration persistante majeure ;
- pas de cellules bloquées fantômes ;
- limites du domaine stables ;
- coût d’update documenté ;
- artefacts connus listés.

---

## 7. Gate Slang 3D

À fournir :

- diagramme ownership texture/device ;
- code minimal d’une passe ;
- TSL et Slang exécutés sur le même cas ;
- capture GPU ;
- image diff ;
- différence de temps GPU ;
- compilation Chrome/Safari ;
- aucun readback ;
- aucune API privée non isolée ;
- décision ADR.

Échec acceptable : démontrer proprement que l’API publique actuelle ne permet pas l’interop voulue et conserver TSL.

---

## 8. Validation scientifique future

### Cantera

- température adiabatique ;
- vitesse de flamme laminaire ;
- profils d’espèces ;
- contre-courant ;
- extinction sous strain.

### FDS/PeleLMeX

- jet de diffusion ;
- pool fire ;
- obstacle froid ;
- manque d’oxygène ;
- panache thermique.

### Objectifs d’ingénierie initiaux

Ce ne sont pas des seuils réglementaires :

- fractions massiques positives ;
- somme des fractions proche de 1 ;
- résidu de projection décroissant ;
- bilan de masse documenté ;
- température adiabatique à quelques pourcents de Cantera après calibration ;
- vitesse de flamme à moins de 5–10 % sur le cas ciblé ;
- tendances convergentes en doublant la résolution.

---

## 9. Format de rapport

Chaque rapport doit contenir :

```text
Commit
Date
Machine
OS
GPU/pilote
Navigateur/version
Node/npm
Résolution/DPR
Paramètres simulation
Paramètres rendu
Commandes exécutées
Résultats
Erreurs
Captures
Mesures
Tests non exécutés
Conclusion Go/No-Go
```
