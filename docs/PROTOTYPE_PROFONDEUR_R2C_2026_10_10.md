# Prototype de profondeur R2c — 10 octobre 2026

**Composition ponctuelle PASS ; coût NO-GO ; défaut historique conservé.**
Ce prérequis de R2c corrige une occultation dans le rendu volumétrique.
Il ne livre pas encore la reconstruction aux contours du rendu réduit,
ni une nouvelle certification de performance de l’application.

## Changement et rollback

Option transitoire `depthMode: 'camera-forward'` de `setFlameRenderOptions`,
contre défaut `historical`. En composition `transmittance`, le rayon part
systématiquement de la caméra. Sa fin est bornée par la profondeur opaque,
puis par le domaine. Les quarante échantillons restent distribués sur ce
segment visible ; un segment exactement nul utilise zéro itération.
Méthode : `camera-forward-opaque-segment-v1`.

Le chemin historique choisit parfois une marche arrière, même près du volume,
et ne coupe alors pas émission et absorption derrière l’objet opaque.
La variante évite cette accumulation. Elle réutilise la texture de profondeur
existante, ajoute un uniforme et ne crée ni texture ni passe de simulation.
Aucun readback GPU par frame. Le mode classique reste historique ; l’option
est indépendante de la disponibilité du champ flamme. `active` dans l’état
API désigne toujours l’optique de durée de vie. Rien n’est sérialisé.

## Preuves GPU

Safe 64×64×128, domaine [12,12,24], centre [0,6.8,0], quarante pas, champs
figés, Chrome 154 visible et Apple Metal 3 non fallback. Six fractions sont
exécutées sur GPU face aux valeurs analytiques. Sept positions de plan et
caméra sont capturées à échelles 0,42 et 1, puis une position après resize :
quinze comparaisons, 45 PNG. Deux PNG supplémentaires testent la lumière
émise derrière le plan noir opaque. Les SHA-256 des 47 fichiers sont relus.

Rapport versionné v3 :
`output/playwright/flame-depth/roadmap-2026-10-10-r6/report.json`.
Sources runtime : `ba89213b011100816ae8b82b16bfdce0afd9147523fcb9079a7bb8a6f3223573`.
Sources + fixtures avant/après :
`b722215bf746d10472106d24a42e3a7a6aed061d8f786926e9924b83d076b531`.
SHA-256 du rapport : `2461e7710940f4b7c985594ac1c5937886dba52fa6bef3fac37535258c4fe9f4`.
Portly `tmp_3ba036af` ; exit 0.

La référence utilise la pose et le rayon réels : les limites d’orbite modifient
légèrement la demande. Un calcul CPU indépendant intersecte ce rayon avec
l’AABB et le plan opaque. Erreur maximale de transmission : **0,001507**, soit
0,151 point, sur PNG linéaires 8 bits. Les champs dye/flame restent identiques
pendant chaque phase figée. Derrière le plan noir, moyenne RGB centrale
historique 63,344 ; variante **0**. Rollback et destruction confirmés.
Ces constantes artistiques ne constituent pas une calibration radiométrique.

Le premier passage est refusé car `applyControls` rétablissait ACES après
l’override de couleur. La fixture force maintenant une sortie linéaire au
vrai tick de capture. Les anciens passages restent archivés, sans les compter
comme preuve du protocole v3. Les gardes CPU testent leurs corruptions ; leur
exécution ne constitue pas un nouveau replay GPU.

## Coût refusé

Campagne antérieure `-r4`, Portly `tmp_ce756047`, exit 2. Protocole de mesure
`held-field-depth-queue-bracket-v1` : trois supports, cinq fenêtres alternées
par mode, trente rendus réels par fenêtre. Marqueurs de queue indépendants,
readbacks seulement en fin de fenêtre explicite ; scratch détruit. L’intervalle
inclut les espaces entre soumissions, exclut le travail des marqueurs et
n’est ni un temps GPU actif isolé ni un FPS de l’app. Les champs restent figés.

| Support | Historique | Caméra avant | Ratio |
| --- | ---: | ---: | ---: |
| Plan devant | 0,423 ms | 1,053 ms | 2,489 |
| Plan derrière | 0,714 ms | 0,881 ms | 1,234 |
| Caméra dedans, plan proche | 0,867 ms | 0,925 ms | 1,067 |

Le critère fixé avant le run exige ≤+10 % dans tous les cas et ≥10 % de gain
avec le plan devant. Il échoue. Le résultat contre-intuitif du segment nul
n’est pas remplacé par un run choisi pour passer. La cause du coût doit encore
être attribuée ; aucun gain de fluidité n’est annoncé. Cette campagne utilisait
une référence d’image nominale ; ses temps bruts restent distincts de la
référence de caméra v3. La mémoire Three reste identique par support, sans
mesure de VRAM du pilote.

## Travail restant

Contours et silhouettes du rendu réduit, plans obliques, caméra libre,
plusieurs profils, budget complet, snapshots/exports, lifecycle et qualification
native. R2c reste ouvert et l’option ne devient pas le défaut. La
[matrice R0b](./BASELINE_ROADMAP_2026_10_10.md) certifie son build précédent ;
les sources runtime modifiées ici demandent un nouveau build et un rejeu final.
