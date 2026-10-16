# Transport des scalaires et précision — R3a

13 octobre 2026. Les passes existantes transportent une bande gaussienne dans
un champ de vitesse constant. **48 cas / 384 payloads Float32 décodés** reçus
et relus, **14 paires de hashes de sept champs restaurés**. Le modèle de
précision observé tient les bornes dans cette portée ; **six cas de l'oracle
initial restent NO-GO**. Runtime ace9/6334 inchangé, aucun défaut promu.

## Ce qui a été exécuté

Safe/Équilibré × X/Y/Z × Courant 0/0,25/0,5/1 × dye semi-lagrangien/MacCormack.
La durée de vie utilise toujours sa passe semi-lagrangienne existante. Son
stockage est **R32F**, celui de densité/température **RGBA16F** : les formats
et chemins de filtrage sont distincts. Captures explicites aux pas 0/1/8/32,
textures niveau 0 entières conservées en Float32 little-endian gzip, avec hashes
compressés et décodés. Ce ne sont pas les octets natifs avec padding GPU.

Uniforme de taille monde fixé aux dimensions de grille : cellule unité,
vitesse unité et dt égal au Courant. Gaussienne d'écart-type deux cellules,
amplitude 0,75, centre au quart de l'axe. Il s'agit d'une fixture numérique,
pas des unités ou du pas physique de l'app. Sources, transport de vitesse,
pression, collisions, refroidissement/dissipation et vieillissement sont exclus.
La passe de finalisation conserve la vie transportée avec lifespan interne zéro ;
la source est nulle. Horloge physique inchangée, aucun rendu de scène.

Les mêmes entrées sont reçues pour les deux chemins et les quatre Courants.
Densité/température identiques, champs non négatifs/bornés et variations
transversales contrôlées. Les sept textures suivies et les uniformes sont
restaurés ; le scratch MacCormack et l'état GPU complet ne sont pas qualifiés.
Moteurs et devices détruits. Aucun readback ajouté à la boucle normale.

## Résultats mesurés

![Mesures des passes existantes](../artifacts/scalar-transport-diagnostic-2026-10-13/scalar-transport-observed.png)

Dans le cas Safe/X/Courant 0,5 à 32 pas :

| Champ / chemin | Pic initial conservé | Variance finale | Somme relative | Déplacement du barycentre |
| --- | --- | --- | --- | --- |
| Vie R32F, semi-lagrangien | 57,53 % | 12,0000 cellules² | 99,99999 % | 16,0000 cellules |
| Dye RGBA16F, semi-lagrangien | 57,81 % | 11,9944 cellules² | 100,456 % | 16,0000 cellules |
| Dye RGBA16F, MacCormack borné | 82,75 % | 5,6198 cellules² | 101,168 % | 15,7214 cellules |

La référence non arrondie prévoit une variance initiale de quatre puis
l'ajout `n × C × (1-C)`, soit huit ici. La vie R32F suit ce résultat dans
l'enveloppe relue : le lissage mesuré ne dépend donc pas uniquement du stockage
half. MacCormack garde davantage de pic dans cette fixture, avec une somme et
un barycentre modifiés ; il ne constitue pas une preuve de transport conservatif.
Cela caractérise ces opérateurs, **sans prouver la cause ni la proportion du
flou dans Torche/Jet**. Source, vieillissement, vitesse réelle, limites et rendu
restent à apparier dans les scènes.

## Écart de l'oracle et précision de l'adapter

L'oracle CPU initial utilise interpolation Float64 et arrondi binary16 nearest-even
au stockage. Le lecteur refuse six points MacCormack/Courant 0,25/pas 32 :
écart max **0,00341796875**, au-delà de la borne 0,003. Les autres contrôles de
réception/restauration passent. Ce refus n'est pas effacé.

Une petite sonde indépendante conserve les retours du filtre en R32F et la
conversion d'écriture en RGBA16F. **192 échantillons** : interpolation manuelle
R32F égale à la formule CPU, écriture half observée vers zéro ; retours du filtre
arrondis, différents de l'interpolation manuelle jusqu'à **0,00018310546875**.
Le nearest-even exact du filtre n'est pas certifié : son approximation diffère
jusqu'à 0,0000152587890625 dans cette sonde. Ce comportement est observé sur cet
adapter, sans garantie universelle WebGPU/Metal.

Un modèle séparé, filtre half approximé nearest-even puis stockage vers zéro,
prédit la matrice reçue avec écart dye max **0,001953125**, dans la même borne
0,003. La vie R32F reste à **8,86 × 10⁻⁶**, borne 0,00003. Le lecteur conserve
les six refus initiaux et publie un verdict limité au modèle observé et à la
réception des données. Aucun seuil n'est augmenté pour obtenir ce verdict.

## Reçus, corrections et suite

Prévalidation/provenance tmp_f032a263 exit 0. Test CPU initial tmp_c9fa0507
exit 1 : hypothèse injustifiée de barycentre conservé précisément par le limiteur.
Tests d'identité, translation, moments binomiaux, traduction affine et bornes
corrigés : tmp_19546fad exit 0. La dérive reste mesurée.

Collecte tmp_4c1dd0df : 48 cas reçus sans erreur moteur, mais chaîne exit 1 au
lecteur ; refus de nom majuscule puis refus numérique conservés. La première
petite sonde tmp_07805821 échoue au wrapper textureLoad 2D. Sources/logs/rapport
conservés ; wrapper 3D existant du moteur utilisé, tmp_8175e97f exit 0.
Lecteur avec modèle observé tmp_30965cf2 exit 0. Contrôles du modèle approximatif
et leurs refus restent dans operations ; aucun résultat physique/GPU inventé.

[Relecture](../artifacts/scalar-transport-diagnostic-2026-10-13/review.json),
[refus initial](../artifacts/scalar-transport-diagnostic-2026-10-13/numeric-envelope-diagnostic.json),
[sonde de précision](../artifacts/scalar-transport-diagnostic-2026-10-13/filter-precision-gpu.json).

Prochaine expérience : apparier Torche/Jet et les chemins dye existants, F1
on/off, sur scènes et cycles complets, avec champs/temps et coût contrôlés.
Les limites des opérateurs doivent accompagner tout gain de détail ; aucune
correction du transport de vie ni extension R3b n'est livrée ici. R3b, R6/R7
conservent leurs dépendances, dont la gate Windows/NVIDIA. Look, options complètes,
physique et R0–R7 restent ouverts.
