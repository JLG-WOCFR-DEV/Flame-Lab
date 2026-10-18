# Roadmap de reprise Flame Lab

Actualisée le **11 octobre 2026**, après le
[bilan Fire Pro et Houdini](./BILAN_FIREPRO_HOUDINI_2026_10_11.md).
Direction : un atelier de scènes de feu dans le navigateur, avec aperçu
réactif, flammes lisibles et sorties reproductibles. Les modes 2D et 3D
restent ensemble. Cette roadmap précise la suite du mandat R0–R7 et conserve
la [roadmap normative](./ROADMAP_ACTIVE.md) et ses gates.

## Acquis à conserver

Sources animées et forces nommées, bibliothèque et prévisualisation, prises
A/B de scène, PNG/flipbooks, configuration et intégration à un renderer/device
partagé sont déjà livrés avec des preuves locales datées. La calibration jet
et fumée est également engagée. Ces fonctionnalités constituent le point de
départ ; leur présence ne qualifie pas tous les profils et parcours.

Le build du 11 octobre à ce checkpoint est **cab8/2b21** : [capture Look corrigée](./CAPTURE_LOOK_FRAMES_R0A_2026_10_11.md),
180 paires A/A identiques et cinq A/B différentes, erreurs/restauration et
rejeu des prises PASS. 1c91/903d conserve sa preuve historique des prises.
Les anciennes certifications restent attachées à leurs empreintes.

## Ordre des prochaines tranches

S/M/L/XL désignent l’effort relatif d’implémentation et de preuve, sans
engagement de délai. Chaque tranche porte une seule intention technique.

| Ordre | Lot et effort | Livrable concret | Critère de sortie |
| --- | --- | --- | --- |
| **1 livré localement** | R0a · M · P0 | Capture Look à champs figés sur frames Three distinctes. | 180 A/A, cinq A/B, erreurs/restauration/reprise natives et lifecycle CPU ; traces retirées. Voir le dossier de preuve. |
| **2** | R2 · M · P1 | Réduire le grain et préserver les langues du jet. | Même état GPU et même cadrage, fonds clair/sombre, Safe/Équilibré ; détail et halo comparés ; coût complet ; retour au rendu actuel. |
| **3** | R1/R5a · L · P1 | Qualifier une petite bibliothèque de scènes complètes. | Torche, jet, foyer, fumée, Nappe, Bois et Pièce : source/forces/caméra/matière cohérentes, phases à temps fixé, arrêt d’émission et panache lisibles, contrôles accessibles. |
| **4** | R2d · L · P1 | Qualifier la cohérence du feu et de sa lumière sur le décor. | Source mobile ou coupée, parois devant/dans/derrière, absence de halo excessif ; coût lumière et invalidation compris ; aucun readback par frame. |
| **5** | R5b/R5c · L · P1 | Consolider les sorties et leur restitution. | PNG/ZIP et configuration reçus, relus dans un consommateur indépendant ; erreurs/annulations restaurent l’état ; cinq profils et exemple partagé qualifiés sur le runtime retenu. |
| **6** | R0b · L · P0 avant certification | Figer le runtime et rejouer la matrice native 8×2, cinq répétitions. | 80 fenêtres exact-rAF attestées ; Safe médiane ≥55 FPS et p95 ≤20 ms dans le protocole existant ; Balanced mesuré sans SLA ; mémoire/lifecycle documentés. |
| **7** | R0c · L · gate normative | Exécuter la campagne rigide sur Windows 11/Chrome/Edge/NVIDIA. | Warp, vitesse de paroi relative, trajectoire en temps simulé et restauration réellement exécutés. Aucun résultat Apple Metal ne remplace cette preuve. |
| **8** | R3/R4 · XL · conditionnel | Étudier transport/pression, multirésolution et sparse en expériences séparées. | Diagnostic nouveau, parité/convergence/couverture et gain de frame entière ; rollback dense ; dépendances numériques respectées. |
| **9** | R6/R7 · XL · P3 | Définir sources de surface causales puis qualification thermique/réactive. | Inventaires bornés, bilans masse/énergie, oracles puis GPU, cas appariés eau/témoin, convergence et domaine de validité publié. |

Les évaluations de coût accompagnent chaque lot. La matrice finale vient
après les modifications runtime retenues. La campagne Windows peut avancer
indépendamment lorsque la plateforme est disponible ; elle reste un préalable
aux extensions numériques qui en dépendent.

## Première tranche livrée

Le défaut A/A du build 1c91/903d se reproduisait sans resize. La correction
utilise les frames Three publiques et conserve le callback original de la
boucle. Les PNG réellement reçus prouvent la répétabilité ; le parcours
complet vérifie erreur, resize, restauration de l’image et reprise du temps.
Les lectures privées et le prototype de politiques de passes sont retirés.
[Preuves de capture R0a](./CAPTURE_LOOK_FRAMES_R0A_2026_10_11.md).

## Prochaine intention

Ouvrir l’expérience de grain/détail du jet à champs figés, sans ajouter de
modèle de combustion ni changer les budgets de simulation. Comparer une
variable de rendu à la fois, puis mesurer son coût complet avant toute
promotion. Les optimisations refusées restent désactivées.

## Règles de décision pour le rendu

Une amélioration doit montrer ce qu’elle apporte à **budget comparable** :
caméra, résolution réelle, profil, seed et temps simulé fixés. Pour distinguer
rendu et dynamique, utiliser d’abord le même état volumique ; mesurer ensuite
le mouvement sur une séquence. Le HDR, le bloom et l’exposition ne doivent
pas cacher une disparition de détail ou une pénétration du décor.

Comparer pixels rendus et temps simulé par seconde réelle, compute, rendu,
frame entière, mémoire et stabilité. Un chiffre FPS en pause, un screenshot
ou un temps de queue ne devient pas un benchmark global.

R2b, R2c et R4a restent NO-GO de promotion. R2d possède un prototype numérique
avec coût NO-GO et qualification visuelle ouverte. Toute reprise exige une
hypothèse nouvelle et un budget mesuré ; recopier l’architecture Fire Pro ne
suffit pas. R4b reste fermé tant que son prérequis de gain n’est pas rempli.
La distinction physique des scènes reste explicite : couper la source est
un arrêt d’émission ; la réserve de bois actuelle est une source VFX.

## Sorties et contrat portable

Conserver les formats actuels tant que le lot n’exige pas leur évolution.
La scène logique permet un redémarrage ; le checkpoint intramoteur restaure
un état GPU local ; un checkpoint portable complet est un troisième contrat.
Cette dernière évolution demande inventaire des champs, versions, limites,
checksums et tests de corruption avant allocation. Elle ne doit pas être
introduite à l’occasion d’un réglage de rendu.

## Protocole de livraison

Exécuter `validate:project` avant et après une intention, puis les contrôles
adaptés au changement. Collisions mobiles : `rigid-motion:check` et
`rigid-motion:behavior`. Sérialisation : migration ; bundle : corruption ;
remapping : masse. Serveurs et jobs gérés par Portly. Figer les sources pendant
les campagnes GPU, conserver les résultats bruts et régénérer le manifeste.

La gate reste **0.6.6-browser-scripted-rigid-motion-campaign-validation**.
Le mandat R0–R7 demeure ouvert après ce bilan ; une décision NO-GO peut clore
une expérience, sans clore les autres livrables.
