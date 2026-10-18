# Étude de géométrie : stock de 5 mL sur une rangée complète

**Intégration ultérieure :** [campagne et résultats du 27 septembre](../artifacts/liquids/resolved-fuel-2026-09-27/RESULTATS.md).
L'import UI a été étendu uniquement à ce domaine en thermique 64 × 48 après
un premier refus conservé. La note ci-dessous garde les calculs et hypothèses
formulés avant exécution ; ils sont distincts des résultats mesurés.

Date : 27 septembre 2026. Statut : **fixture expérimentale proposée, sans
exécution GPU, test ou résultat visuel dans cette note**. La fixture
[`finite-fuel-5ml-resolved.json`](../scripts/liquids/fixtures/finite-fuel-5ml-resolved.json)
décrit un nouveau système physique : domaine, profondeur effective,
confinement et allumeur changent. Il ne s'agit pas d'une convergence à scène
constante. La fixture historique et l'exemple intégré restent disponibles.

L'intention est de représenter les 5 mL par au moins huit colonnes et une
rangée pleine au début de la chauffe, sans changer le moteur, les densités,
la chimie, les forces ni les invariants. Une seule maille d'épaisseur reste
une représentation grossière ; le mot « resolved » du fichier ne certifie
ni une surface convergée ni un film liquide physiquement résolu.

## Contrainte volumique et géométries examinées

La fixture historique mesure `2 × 1,5 m`, profondeur `0,1 m`, à 64 × 48.
`dx=dy=31,25 mm` ; son rectangle de fuel mesure `250 × 0,2 mm`.
Il occupe huit colonnes avec `alphaF=0,0064` sur une seule rangée.
La masse est correctement initialisée, mais son épaisseur est très inférieure
à la maille.

Pour huit cellules pleines, chacune doit contenir
`5 mL / 8 = 0,625 mL`. Sur une grille isotrope 64 × 48 :

```text
8 × dx × dy × profondeur = 5e-6 m³
largeur fuel = 8 dx ; épaisseur fuel = dy
volume domaine = 64 × 48 × 0,625 mL = 1,92 L
```

| Option | Domaine 64 × 48 | Profondeur | Maille | Rectangle de fuel en coupe | Appréciation |
| --- | --- | --- | --- | --- | --- |
| A | 0,16 × 0,12 m | 100 mm | 2,5 mm | 20 × 2,5 mm | Profondeur cinq fois supérieure à la largeur du stock et faible hauteur libre ; représentation planaire peu adaptée à cette étude |
| **B retenue** | **0,32 × 0,24 m** | **25 mm** | **5 mm** | **40 × 5 mm** | Petit réservoir de 40 × 25 mm, stock de 5 mm de haut ; compromis de dimensions explicites |
| C | 0,64 × 0,48 m | 6,25 mm | 10 mm | 80 × 10 mm | Davantage de hauteur physique, mais profondeur inférieure à l'épaisseur et pertes par unité de volume plus fortes dans ce modèle |

Les trois options donnent exactement 5 mL et huit cellules pleines en
arithmétique réelle. Elles ont le même volume total de domaine ; choisir
une coupe plus grande tout en réduisant la profondeur ne crée pas davantage
d'oxygène initial. L'option B n'est pas choisie d'après un résultat de campagne.

## Bac retenu et confinement

Le fuel remplit la largeur intérieure du petit bac, afin de ne pas se
réétaler immédiatement sur un fond plus large. Sans tension superficielle,
un rectangle de huit colonnes placé sur un fond de 38 colonnes pourrait
rapidement redevenir une couche sous-maille. Le confinement introduit ici
est donc une partie annoncée de la nouvelle expérience.

| Élément | Rectangle `(x, y, largeur, hauteur)`, mètres | Cellules |
| --- | --- | --- |
| Fond | `(0,135 ; 0,020 ; 0,050 ; 0,005)` | Colonnes 27–36, rangée 4 : 10 solides |
| Paroi gauche | `(0,135 ; 0,025 ; 0,005 ; 0,015)` | Colonne 27, rangées 5–7 : 3 solides |
| Paroi droite | `(0,180 ; 0,025 ; 0,005 ; 0,015)` | Colonne 36, rangées 5–7 : 3 solides |
| Fuel | `(0,140 ; 0,025 ; 0,040 ; 0,005)` | Colonnes 28–35, rangée 5 : 8 cellules initialement pleines |

Les indices commencent à zéro. Toutes les parois suivent la grille. Les
rectangles de fuel et de solides ne se chevauchent pas géométriquement ;
ils partagent les interfaces du fond et des côtés. Le bac est ouvert en
haut et reste connecté au haut atmosphérique du domaine, conformément au
solveur de pression actuel. Les arrondis de coordonnées décimales lors de
l'initialisation doivent être contrôlés par les bilans habituels.

Le fond intérieur est à `y=25 mm`, le fuel monte à `30 mm`, les parois
montent à `40 mm`. Il reste deux rangées gazeuses dans le bac au départ.
La capacité jusqu'au bord vaut `40 × 15 × 25 mm³ = 15 mL` ; le volume libre
initial dans le bac est donc 10 mL. Le confinement empêche l'étalement latéral
sur le fond, mais ne garantit pas que les huit cellules restent pleines :
projection, mouvement, évaporation et débordement peuvent déplacer le liquide.
Mesurer cette évolution pendant la chauffe est nécessaire.

## Masse, air et capacités thermiques initiales

Les calculs suivants utilisent les constantes du modèle et la géométrie
initiale, sans simulation :

| Quantité | Valeur attendue |
| --- | ---: |
| Volume d'une cellule | `6,25e-7 m³ = 0,625 mL` |
| Volume de fuel | `8 × 0,625 = 5 mL` |
| Masse de fuel, densité 750 kg/m³ | `3,75 g` |
| Masse par cellule de fuel pleine | `0,46875 g` |
| Capacité thermique d'une cellule de fuel, cp 2 200 J/kg/K | `1,03125 J/K` |
| Capacité thermique du stock | `8,25 J/K` |
| Volume total du domaine | `1,920 L` |
| Volume de solides, 16 cellules | `10 mL` |
| Volume d'air initial | `1,905 L` |
| Masse d'air initial, densité 1,2 kg/m³ | `2,286 g` |
| Oxygène initial, part massique 0,233 | `0,532638 g` |
| Capacité thermique de l'air initial | `2,312458 J/K` |
| Capacité thermique d'une cellule d'air pleine | `0,0007586805 J/K` |

Le cp du mélange d'air utilisé ici vaut
`0,233 × 918 + 0,767 × 1040 = 1011,574 J/kg/K`.
La masse de fuel par colonne est la même que dans l'ancienne fixture : une
cellule pleine est 156,25 fois plus petite en volume, tandis que `alphaF`
passe de 0,0064 à 1. En revanche, l'air d'une cellule pleine contient
156,25 fois moins de masse et de capacité thermique.

L'ancien domaine contenait environ 293,55 L d'air. Le nouveau stock
d'oxygène initial ne peut soutenir, avec le coefficient du modèle de
3 kg O₂/kg fuel, que `0,177546 g` de fuel, soit **4,73456 % du stock**, avant
renouvellement. Cette borne d'inventaire n'est pas une prédiction de combustion
effective. La suite dépend des échanges au haut ouvert, du mélange et des
limitations locales de vapeur. Il ne faut pas comparer les durées d'épuisement
des deux scènes comme si seule la résolution avait changé.

La profondeur passe de 100 à 25 mm. Elle intervient dans les masses, les
surfaces d'échange et les pertes du modèle. Par exemple, la loi de pertes
utilise une surface `2 dx dy` : à température et fraction identiques, son
rapport surface/volume augmente lorsque la profondeur diminue. Aucun
coefficient physique n'est compensé pour reproduire artificiellement
l'ancienne scène.

## Allumeur initial proposé

Les commandes ne sont pas persistées dans le document de scène. Les
coordonnées historiques `(1 ; 0,18)` et le rayon de 0,12 m ne conviennent
pas à cette nouvelle géométrie. Pour le premier diagnostic :

```text
tool = ignite
x = 0,160 m ; y = 0,0325 m
radius = 0,010 m
ignitionWatts = 100 W
litresPerSecond = 0
cible d'observation = 5 s simulées de chauffe, sans garantie d'allumage
```

Le centre se trouve dans la première rangée gazeuse au-dessus du fuel.
`sigma=max(radius/2, 0,7 max(dx,dy))=5 mm`, soit une maille. Le support
est tronqué à `3 sigma=15 mm`. Il reste horizontalement entre les parois
intérieures ; le fond solide coupe la partie inférieure du support. Aucun
centre de cellule situé sous le fond n'est inclus pour ces coordonnées.
Le support actif couvre 22 centres de cellules, dont six dans le fuel.
Les deux cellules de fuel extrêmes ne sont pas chauffées directement au
départ ; leur évolution dépend des échanges et du transport.

La somme des poids gaussiens sur les cellules non solides vaut
`5,864201215`. Le calcul statique reproduit le stencil et l'exclusion des
solides du normaliseur CPU de commandes ; il ne constitue pas une validation
de l'exponentielle WGSL. Avant la réserve relative de deux ppm du runtime :

| Répartition initiale à 100 W | Valeur |
| --- | ---: |
| Part directement affectée au fuel | `25,8798 %`, soit `25,8798 W` |
| Part directement affectée au gaz | `74,1202 %`, soit `74,1202 W` |
| Puissance de la cellule de fuel la plus sollicitée | `9,12761 W` |
| Puissance de la cellule de gaz la plus sollicitée | `15,04889 W` |
| Pente initiale de température au pic fuel, sans échange ni transport | `8,851 K/s` |
| Pente initiale au pic gaz, sans échange ni transport | `19 835,6 K/s` |

Cette dernière valeur montre la forte sensibilité à la petite capacité
thermique gazeuse ; elle n'annonce pas une température atteinte. À dt maximal
`1/120 s`, elle correspondrait à environ 165 K injectés dans cette cellule
pendant un pas si tous les autres processus étaient absents. Le CFL, les
flux et les pertes du vrai calcul modifieront cette évolution. Les diagnostics
de température, de bilan et d'arrêt doivent être conservés même en cas
d'échec ; la puissance ne doit pas être augmentée uniquement pour faire
réussir une assertion de combustion.

Passer uniformément le stock de 293,15 à 340 K, seuil d'évaporation du fuel
du modèle, nécessite `8,25 × 46,85 = 386,5125 J` de sensible. Cinq secondes
à 100 W demandent 500 J à la source, mais environ 129,4 J seulement iraient
directement au fuel si la répartition initiale restait constante. Des échanges
gaz/liquide peuvent en ajouter, et des pertes en retirer. Le centre pourrait
se réchauffer avant les bords ; ni cette comparaison énergétique ni la
température du gaz ne garantissent une vaporisation ou une flamme à 5 s.

La chauffe de 100 W est un protocole exploratoire documenté, pas une
calibration de briquet ou de combustible réel. Garder la puissance constante
pour le premier essai et rapporter le temps simulé réellement atteint. Une
limite de sous-pas peut arrêter l'observation avant cinq secondes lorsque
la vitesse fait diminuer dt ; elle ne doit pas être masquée par un temps
nominal ou une image choisie hors protocole.

## Haut ouvert, eau et limites de l'étude

Le fuel initial est à 210 mm sous le haut du domaine. Le bord du bac est à
200 mm de ce haut. Un panache peut donc atteindre la sortie pendant
l'observation. À titre de simple échelle cinématique, 210 mm sont parcourus
en 0,21 s à 1 m/s, sans que cette vitesse soit prédite ici. Les pertes de
chaleur et de produits par le haut doivent être distinguées des pertes
thermiques locales et de l'arrêt de réaction. Une capture dont le panache
est coupé ne prouve pas une flamme courte ni une extinction physique.

Le protocole initial ne verse pas d'eau. Les anciens paramètres de versement
doivent être redimensionnés explicitement avant une extension : `0,1 L/s`
représente 100 mL/s et remplit les 10 mL de volume libre du bac en seulement
0,1 s si toute la dose y est acceptée. Même le minimum de l'interface actuelle,
0,05 L/s, est important à cette échelle. Un futur essai peut définir une dose
en mL puis son débit et sa durée, en contrôlant le ledger accepté/rejeté ;
il ne doit pas réutiliser automatiquement les coordonnées historiques.

Cette fixture ne crée pas de tension superficielle, de mouillage, de ménisque,
de viscosité calibrée ni de modèle de film. Les parois sont des solides
alignés d'une maille, sans modèle thermique de récipient. La profondeur est
une extrusion effective ; les mouvements et pertes hors du plan ne sont
pas résolus. Le mode mécanique reste incompressible, sans dilatation low-Mach.
Une géométrie initiale mieux représentée ne corrige pas ces limites.

## Vérifications attendues avant interprétation visuelle

La création de cette note et de la fixture comprend lecture des sources et
calculs statiques de volumes, capacités et poids gaussiens. Aucun test de
parse, build, run GPU, serveur ou capture n'a été exécuté par son auteur.
Les résultats d'intégration doivent être ajoutés dans de nouveaux artefacts
propres à cette étude.

Lors d'une campagne explicitement demandée, vérifier d'abord 5 mL et 3,75 g,
les huit cellules initiales, la disponibilité du mode choisi et l'absence de
commande résiduelle. Aux checkpoints bornés : consigner temps, pas, dt, CFL,
flags, température, fuel liquide/vapeur/brûlé, oxygène, énergie livrée et
sorties hautes ; mesurer aussi le nombre de cellules de fuel encore proches
de plein et le profil de fraction. Joindre visuel et diagnostic du même état.
Une phase sans allumeur doit garder le dernier état et ses inventaires.

L'absence de flamme au premier essai reste un résultat recevable. Toute
révision du support, de la puissance, de la durée ou du domaine doit être
annoncée comme un nouveau protocole avec l'essai précédent conservé.
