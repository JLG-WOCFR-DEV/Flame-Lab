# Collecte amortie des bornes de flamme R4a

Le prototype collecte la zone active pendant le transport de la fumée et
retire une passe GPU. Deux campagnes Chrome/Apple Metal confirment la parité
locale et un gain sur les supports localisés, mais le volume plein coûte
15 à 20 % de plus que le dense. **NO-GO de promotion** : le dense reste le
défaut, le prototype est désactivé et le sparse complet R4b n'est pas ouvert.
Ce verdict clôt cette expérience locale, pas la roadmap R0–R7.

## Contrat et ordre des passes

Méthode `dye-advection-current-field-bounds-workgroup-v1`.
Le corps de l'advection dye est partagé entre le chemin historique et le
nouveau nœud. La collecte relit exactement les champs A courants : flamme,
densité et vitesse projetée quantifiée. Les trois loads supplémentaires sont
comptés dans le coût ; la collecte ne se réduit pas au volume visible.

- support : union flamme positive et densité positive ;
- marge : maximum global du déplacement par axe, arrondi vers l'extérieur,
  plus les deux cellules historiques ;
- croissance immédiate, hystérésis de 120 sous-pas avant contraction ;
- non-fini dans un champ de support ou la vitesse : couverture du domaine entier ;
- pression, vitesse, fumée et collisions restent calculées sur le domaine dense.

Chemin R4a : projection → clear des bornes → dye et collecte → éventuelle
correction MacCormack → finalisation des bornes → transport de flamme.
Le chemin précédent conserve dye → clear/réduction/finalisation → flamme.
Le nouveau scheduler retire un dispatch à celui-ci ; par rapport au dense,
clear et finalisation restent deux dispatches supplémentaires.

64 invocations par groupe ; dispatch arrondi à un multiple de 64, avec
accès aux textures gardé par le nombre réel de cellules. Les lanes hors grille
participent à toutes les barrières avec des valeurs neutres. Trois tableaux
locaux de 64 vec3 représentent 3 KiB par groupe. Aucun nouveau buffer ou
volume persistant, device, readback par frame ou rebuild collision.
La mémoire physique du driver n'est pas mesurée.

Le réglage interne `setFlameBoundsFusion(true)` exige aussi la flamme et
`activeBox=true`. Son défaut est false ; il reste transitoire, hors scène,
bundle et configuration exportée. Rollback : false rétablit la réduction
séparée ; `activeBox=false` rétablit le dense. Un nœud de fusion absent
sélectionne la réduction historique. Aucun paramètre utilisateur ni format
persistant n'est ajouté.

## Preuve de couverture et de parité

Chaque campagne comporte cinq phases, avec un moteur/device isolé par phase :

- neuf cas sur 17×19×33 puis 64×64×128 : support immobile/mobile/déconnecté/plein,
  bord extrême, densité seule, vitesse signée hors support, dt nul et NaN de bord ;
- bornes comparées à la réduction séparée et à l'oracle CPU sur les valeurs
  réellement relues ; dye B bit-identique et transport de flamme identique au
  dense pour les huit cas finis ; le NaN vérifie le repli des bornes ;
- croissance, contraction à vide, reset et restauration explicite de support ;
  restauration de session par l'API de production pour densité/vitesse ;
- Torche et Jet, Safe et Équilibré, semi-lagrangien et MacCormack : huit cas,
  chacun rejoué en dense, réduction séparée et collecte amortie pendant 120
  sous-pas. Les cinq champs vitesse A, dye A et flamme A/B/source ont les mêmes
  empreintes de valeurs Float32 décodées. Ce ne sont pas des hashes de toutes
  les ressources GPU ou une preuve de conservation physique.

24 PNG reçus et décodés par campagne ; le lecteur vérifie leurs octets/SHA,
les variantes et les phases et rejette 14 corruptions de rapport. Un rapport
GPU r1 gelé est protégé par son SHA dans les tests CPU, avec neuf refus dont
un verdict stocké falsifié. Le test rejoint `volume-simulation-step:behavior`.
La lecture CPU de cette preuve ne produit pas de nouveau résultat GPU.

## Coût et critère fixé avant les mesures

Neuf séries de 80 soumissions par variante/support, ordre dense/séparé/amorti
rotatif après préchauffage. Le temps comprend encodage CPU et fin de queue
pour le dye, le transport de flamme et toute la collecte/finalisation.
Les résolutions des timestamps se font hors chronométrage. Il ne s'agit ni
de timestamps GPU isolés, ni de FPS, ni de p95 de frame entière.

Critères : médiane des ratios appariés ≤ 0,95 sur chaque support localisé,
gain absolu supérieur à deux fois la plus grande MAD des temps dense/amorti,
et ratio ≤ 1,05 sur le plein. Tous doivent passer ; le verdict est recalculé
depuis les séries brutes, sans faire confiance au champ de conclusion.

| Rejeu | Support | Dense ms | Séparé ms | Amorti ms | Ratio apparié | Gate |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| r1 | Localisé immobile | 0.365 | 0.450 | 0.319 | 0.899 | PASS |
| r1 | Localisé mobile | 0.356 | 0.434 | 0.314 | 0.882 | PASS |
| r1 | Plein | 0.341 | 0.502 | 0.411 | 1.198 | NO-GO |
| r2 | Localisé immobile | 0.442 | 0.574 | 0.409 | 0.907 | PASS |
| r2 | Localisé mobile | 0.447 | 0.500 | 0.392 | 0.872 | PASS |
| r2 | Plein | 0.426 | 0.681 | 0.496 | 1.150 | NO-GO |

La variation des temps absolus entre replays impose de garder les ratios
appariés et les séries brutes. Les deux séries refusent le plein. Le gain
localisé ne justifie pas l'activation générale. Le coût de frame entière
n'est pas qualifié ; une promotion demanderait aussi cette preuve et un
retour dense efficace sur le cas défavorable, avant toute étude R4b.

## Sources et rapports figés

Runtime de 344 fichiers : `0ada19f8df9288e9394dfc37e2da680ffccc087ef6f8952f67305e03b96ad026`.
Runtime et fixtures : `05269ab60a245e87df8e9485cc5e5a2314cc740fbfe51f297594310858c55e17`.
Empreintes identiques avant/après chaque campagne et entre les deux campagnes.
Une navigation par phase, aucun rechargement Vite et aucune erreur page/GPU.
Les warnings Three de préparation restent dans les logs bornés des phases.

- [r1](../output/playwright/flame-bounds-fusion/qualification-r1/report.json),
  SHA `88e560cdff034edb91122a54108540400cd06bbc4e14621f677f4c69f280ba35` ;
- [r2](../output/playwright/flame-bounds-fusion/qualification-r2/report.json),
  SHA `5d314c2b9af4b1ca74ebe48b831b8b6ba6f0cea8db8e7ef5dafb04969818d53f` ;
- 353 fichiers archivés sous
  `artifacts/flame-bounds-fusion-2026-10-10/source-fixtures/`,
  avec empreintes dans `source-files.json`.

`tmp_63d08d64` : validation projet préalable, exit 0.
Le premier contrôle de types a refusé l'accès bitAnd d'un BitcastNode typé ;
la même annotation TslNode que la réduction historique corrige ce contrat.
`tmp_8e06fea8` : types et scheduler PASS, neuf cas du pilote edge PASS,
exit 1 attendu du validateur qui refuse une campagne limitée à une phase.
`tmp_2aabdaff` et `tmp_6844b73b` : cinq phases/parité PASS, coût NO-GO,
exit 2. Les deux rapports refusés en coût sont conservés.

La gate Windows 11/Chrome/Edge/NVIDIA reste ouverte. Les collisions mobiles,
la chimie, le port Slang, le checkpoint portable et les recettes animées
R5a gardent leurs lots distincts. Aucun code Fire Pro n'est adapté ; la
factorisation du corps dye conserve la provenance Three.js r185 existante.

## Compilation et parcours natif

`tmp_a49a41cd` : lecteur r2, validation projet, types et compilation web PASS,
puis exit 1 : le contrôle de provenance native refuse correctement la base
web `/` au lieu de `./`. Le test natif ne s'exécute pas dans ce job.
`tmp_d15be71b`, exit 0 : `desktop:build`, provenance et formulaire natif PASS.

Build `ba937ca40bbfdd040640d492dd495ea0df3059bcfcf937735df7d51bf03ba9ea`, 57 outputs
`3db746c537dd9d76d00009339fa4f75601ac7543ac74e25c772b6449cf2f7b95`.
[Rapport natif](../artifacts/png-sequence-qualification-2026-10-10/r4a-default-r1/report.json),
SHA `63e80d7d028004d52fbe949b0d60767109ea55abd8bf9d6418e55ff2eebee4ab` :
Safe/Torche, rendu par défaut avec F1 et R4a désactivés, neuf téléchargements
complétés dont configuration/bundle ; 24 PNG/12 s, annulations bouton/Échap,
erreur d'encodage, atlas et métadonnées API. Temps 8,016667 s immédiatement
restauré, pixels de la prise restaurés exactement. La réception configuration
est vérifiée au clavier avec checksum apparié. Ce parcours vérifie le chemin
par défaut ; il ne qualifie pas le coût natif de la fusion. L'anomalie de
temps native initiale R5c reste inexpliquée, malgré les nouveaux replays PASS.

La validation documentaire finale et l'intégrité du manifeste suivent cette
réconciliation ; aucune matrice finale, validation physique ou Windows n'est
déduite de ce contrôle.
