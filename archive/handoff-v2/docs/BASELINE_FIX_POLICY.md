# Politique de correction pendant PR-000

PR-000 doit établir une preuve du code v0.3, pas le transformer en v0.4. Cette politique évite qu’un agent utilise un échec de baseline comme prétexte pour refactorer l’architecture entière.

## Catégories

### Classe A — correction autorisée et attendue

Une modification est de classe A lorsqu’elle est strictement nécessaire pour obtenir l’un des éléments suivants :

- `npm install` ou génération du lockfile ;
- typecheck avec les dépendances réelles ;
- build Vite ;
- initialisation WebGPU ;
- fonctionnement sous React Strict Mode ;
- destruction correcte lors d’un mount/unmount ;
- compilation des shaders WGSL présents ;
- affichage des dix diagnostics ;
- reset, pause et resize sans erreur.

Exemples : correction d’un import, d’un type devenu incompatible avec la version épinglée, d’une course de lifecycle reproductible, d’un binding erroné ou d’une ressource oubliée lors du teardown.

### Classe B — dette à consigner, sans corriger dans PR-000

- absence de récupération après `device.lost` ;
- absence de pause `visibilitychange` ;
- manque de timestamp queries ;
- absence de tests scientifiques ;
- résolution fixe ;
- UI de démonstration ;
- gradient CSS ;
- absence de backend 3D ;
- Jacobi/multigrille à optimiser ;
- nouveau format de preset.

Ces points sont ajoutés à `docs/ISSUE_BACKLOG.md` avec preuve et PR cible.

### Classe C — interdite pendant PR-000

- port du volume Three.js ;
- ajout de React Three Fiber ;
- ajout de Base UI/StyleX ;
- changement du modèle de combustion ;
- passage low-Mach ;
- changement de topologie MAC ;
- remplacement du multigrille ;
- mise à jour générale des dépendances ;
- reformatage global ;
- renommage massif ;
- migration des shaders vers une nouvelle convention ;
- optimisation sans mesure avant/après.

## Budget de diff

Une correction PR-000 doit viser :

- moins de cinq fichiers applicatifs modifiés par problème ;
- aucun changement d’image intentionnel ;
- aucun nouveau package runtime sauf nécessité démontrée ;
- un test ou une procédure reproductible pour chaque bug corrigé ;
- un rollback simple.

Un dépassement doit être justifié dans le PR avec : cause racine, alternatives rejetées et preuve qu’une PR séparée ne serait pas viable.

## Processus face à un échec

1. Reproduire deux fois.
2. Capturer environnement, commande et log complet.
3. Classer : configuration, dépendance, type, shader, runtime GPU, lifecycle ou numérique.
4. Chercher le changement minimal.
5. Vérifier que le correctif ne modifie ni équations ni rendu attendu.
6. Ajouter la preuve au `docs/BASELINE_REPORT.md`.
7. Mettre à jour `docs/STATIC_CODE_AUDIT.md` si le correctif invalide une observation.

## Definition of done PR-000

- lockfile commité ;
- commandes du runbook réussies ou échec explicitement documenté avec blocage externe ;
- rapport matériel/navigateur ;
- capture des diagnostics ;
- test Strict Mode ;
- session continue minimale de cinq minutes ;
- aucun readback par image ;
- aucune ressource tardive perdue pendant unmount ;
- manifeste régénéré ;
- `handoff.json.status` mis à jour seulement après validation réelle.
