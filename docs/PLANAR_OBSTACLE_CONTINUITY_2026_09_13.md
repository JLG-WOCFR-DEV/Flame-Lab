# Continuité de la flamme avec un obstacle 2D — 13 septembre 2026

## Défaut reproduit

Sur le GPU réel du navigateur intégré macOS, la flamme peut sembler figée
après ajout/déplacement d'un obstacle alors que le compteur continue d'avancer.
La vitesse maximale s'emballe et le pas CFL effectif s'effondre.
Le compteur affiche le temps demandé, pas ce pas réduit sur GPU.

Reproduction déterministe : grille 256², contrôles par défaut, 240 pas libres,
120 pas avec disque, déplacement de X=0,5 vers 0,62 puis 120 pas supplémentaires.
Avant correction : maximum CFL 77,17 en domaine libre, 915,46 après ajout,
14 407,70 après déplacement ; pas effectif respectif 9,33 ms, 0,786 ms,
0,050 ms. Effacer seulement la pression au changement d'obstacle reproduit
le même emballement. Remplacer les corrections grossières par 32 lissages
sur la grille fine le supprime dans cette reproduction.

Les masques SDF reconstruits indépendamment à chaque niveau ne garantissent
pas la compatibilité de l'opérateur de pression près des obstacles.
La correction grossière est donc désactivée quand un obstacle est actif.
Une projection Jacobi amortie de 32 itérations conserve la pression précédente
et les champs de flamme. Aucun reset, nouveau shader, nouveau device ou
readback n'est ajouté au chemin normal. Sans obstacle, les cycles multigrilles
existants restent actifs. Le laboratoire indique la méthode active.

## Vérification reproductible

- `npm run planar-obstacle:behavior` : méthode hôte réelle, trois formes,
  coût borné, offset d'uniformes et retour à la multigrille sans obstacle.
  Inclus dans `npm run numerics:check` et `npm run validate:project`.
- Démarrer/réutiliser Vite via Portly, ouvrir
  `/scripts/fixtures/planar-obstacle-gpu.html?size=768` puis cliquer
  **Run GPU regression**. Répéter avec `size=256`.
  Cette fixture de développement n'est pas incluse dans `dist`.
- Chaque campagne utilise 840 pas fixes : chauffe, contrôle, disque,
  déplacement/redimensionnement, déflecteur tourné, piliers, retrait.
  Les lectures GPU sont limitées aux captures explicites entre phases.
  Les assertions vérifient chaleur présente, évolution des champs,
  pas CFL supérieur à 0,5 ms et conservation exacte des scalaires lors
  d'une modification pendant la pause.

Résultats exécutés sur le navigateur intégré macOS : **PASS** à 256² et 768².
À 768², après correction, les phases avec obstacle gardent un pas effectif
entre 4,48 et 7,55 ms ; aucun scalaire thermique non fini observé.
À 256², les mêmes phases restent entre 5,61 et 8,22 ms.
Validation complète exécutée avant et après : **PASS**.
React Doctor sur le composant précédent et corrigé : **93/100** dans les deux
cas, même avertissement de complexité préexistant, aucune erreur nouvelle.

## Limites et rollback

Les 32 itérations sont une projection approximative à coût borné, pas une
preuve de convergence de pression. La campagne couvre les réglages et phases
ci-dessus, pas tous les paramètres ni une endurance prolongée. Windows,
Chrome/Edge/NVIDIA et la campagne rigide Volume3D restent à valider séparément.
Le correctif ne modifie pas les collisions mobiles 3D.

Le rollback technique est le retrait de la branche obstacle dans
`GpuMultigridPressureSolver.encodeSolve`. Il réintroduirait le défaut observé ;
réactiver les corrections grossières avec obstacles exige d'abord un opérateur
compatible et la réussite de cette campagne GPU.
