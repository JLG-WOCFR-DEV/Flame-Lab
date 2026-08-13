# Protocole de parité visuelle

## 1. But

Déterminer si l’intégration puis la modularisation du backend 3D conservent le comportement visuel de la source r185. Ce protocole ne cherche pas un pixel-perfect inter-GPU.

## 2. Références

- source upstream verrouillée ;
- captures upstream/locales ;
- mêmes paramètres ;
- même caméra ;
- même taille de canvas et DPR ;
- même GPU/navigateur pour une comparaison stricte.

## 3. Presets de capture

### V-PARITY-01 — Feu stationnaire

```text
grid 100×100×200
pressure iterations 2
fixed step 1/120
raymarch steps 16
resolution scale 0.5
simulation on
emitter temperature upstream default
capture après warmup défini
```

### V-PARITY-02 — Déplacement de la théière

Capturer après une trajectoire et durée déterminées ; conserver transform et timing.

### V-PARITY-03 — Arrêt d’émission

- warmup ;
- température émetteur à zéro à `t0` ;
- captures `t0+0.25`, `+1`, `+2.5`, `+5 s` ;
- flamme décroissante, fumée persistante puis dissipée.

### V-PARITY-04 — Rendu isolé

Captures : Scene, Output, Velocity, Depth et autres diagnostics disponibles.

## 4. Sidecar obligatoire

```json
{
  "id": "V-PARITY-01",
  "commit": "...",
  "upstreamCommit": "2431a09f46f34c560bc8e44b33be0e567723d5b9",
  "gpu": "...",
  "browser": "...",
  "canvas": [1920, 1080],
  "dpr": 1,
  "seed": 12345,
  "time": 4,
  "parameters": {},
  "features": {}
}
```

## 5. Comparaison

### Même machine

Mesures possibles :

- SSIM/perceptual diff comme indicateur ;
- histogramme luminance/couleur ;
- silhouette/occupation du volume ;
- centre de masse de densité ;
- transmittance moyenne ;
- durée de persistance après arrêt.

Les seuils ne sont fixés qu’après baseline. Un seuil arbitraire ne doit pas bloquer sans validation visuelle.

### Machines différentes

Comparer surtout :

- structure du panache ;
- présence/absence d’artefacts ;
- dynamique de l’arrêt ;
- clipping ;
- stabilité temporelle ;
- diagnostics.

## 6. Sources de delta acceptables

- précision/driver ;
- bruit et seed ;
- tone mapping/couleur du canvas ;
- DPR ;
- ordre de compositing ;
- variation de timestep si frame drop.

Chaque delta accepté est écrit dans `UPSTREAM_DELTA.md`.

## 7. Échecs bloquants

- fumée ou feu absents ;
- volume traversé par un clipping grossier ;
- arrêt d’émission ne laisse aucune fumée alors que les paramètres sont identiques ;
- caméra/lumière différentes sans raison ;
- migration qui modifie simultanément physique et rendu ;
- comparaison sans sidecar.
