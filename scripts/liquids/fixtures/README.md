# Scènes de qualification liquide

Documents logiques v2, importables par **Importer scène**. L'import remet à zéro
les champs dynamiques. Ces fixtures définissent des conditions initiales ;
elles ne constituent pas une preuve que la campagne associée a réussi.

- `cold-water-rest.json` : eau à 293,15 K, volume initial 14,84375 L.
  Sert à mesurer repos hydrostatique, vitesses parasites et conservation longue.
- `finite-fuel-5ml.json` : 5 mL de carburant modèle à 293,15 K, soit 3,75 g.
  Aucune source continue ni énergie d'allumeur n'est incluse. La couche de
  0,2 mm est représentée par des fractions de cellule, sans modèle de film,
  de mouillage ou de tension de surface. Combustion et extinction restent
  à qualifier après intégration thermique.

Les obstacles sont alignés sur les deux grilles 64 × 48 et 128 × 96.
Une campagne de convergence peut changer seulement `nx`/`ny`, en conservant
dimensions, volumes, températures et protocole en temps simulé.
