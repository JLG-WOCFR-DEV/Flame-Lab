# Références du handoff

## Captures utilisateur

- `screenshots/teapot-fire-01.png` — théière, flamme et éclairage volumétrique.
- `screenshots/teapot-fire-02.png` — panache plus développé, contrôles d’émetteur.
- `screenshots/teapot-smoke-extinguished.png` — température de l’émetteur à zéro, fumée persistante.

Ces images servent de cible visuelle, pas de spécification scientifique.

## Revue Grok

`grok-review.txt` contient le texte fourni par l’utilisateur. Il a contribué au cadrage initial, mais le handoff corrige notamment :

- le statut/maturité des APIs ;
- le fait que WebGL2 ne remplace pas le compute WebGPU ;
- l’obligation de partager le même `GPUDevice` ;
- la distinction TSL/Slang ;
- la nécessité de valider le runtime réel ;
- la différence entre projection incompressible et low-Mach.

## Upstream Three.js

Le fichier officiel n’est pas embarqué automatiquement dans ce bundle. Le code doit être récupéré depuis le tag piné :

```text
https://raw.githubusercontent.com/mrdoob/three.js/r185/examples/webgpu_volume_fire.html
https://raw.githubusercontent.com/mrdoob/three.js/r185/LICENSE
```

Ne pas utiliser la branche `dev` pour la première intégration. Enregistrer le tag/commit et le SHA-256 lors du fetch.
