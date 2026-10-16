# Grain du jet R2 — départ des rayons, 11 octobre 2026

**NO-GO de promotion.** Réduire ou recentrer le décalage du départ des rayons
ne restaure pas le détail des langues et laisse apparaître des stries en
Safe. Le runtime demeure `cab8/2b21`, sans changement de shader livré,
de simulation, de format ou de budget. Le grain et le détail R2 restent ouverts.

## Hypothèse et protocole

Le raymarch de Three r185, conservé dans `FlameVolumetricLightingModel`, ajoute
`offset × stepSize` à la distance avant le premier échantillon. Le décalage
Safe actuel est un bruit bleu spatial stable sur [0 ; 0,4]. Équilibré utilise
un bruit animé sur [0 ; 1]. Le shader livré n’est pas modifié : le fixture
remplace explicitement `volumeMaterial.offsetNode` puis restaure le nœud initial.
Aucune adaptation de code Fire Pro.

Quatre variantes : actuelle, centrée en 0,5 de largeur 0,4, centrée de largeur
0,2, point médian constant. Jet animé avec réglages/caméra de la recette livrée,
Safe et Équilibré, 120/360/960 sous-pas à 1/120 s. Deux fonds `#050508` et
`#d6d6d6`, quatre graines puis répétition de la première. Sol/murs masqués
uniquement pendant la capture pour rendre les fonds visibles. Denoise spatial
conservé selon le profil, historique temporel désactivé pour isoler la mesure.
Les frames passent par le callback public de Three et `FrozenRendererFrames` ;
chaque rendu soumet au moins trois appels. Les PNG sont reçus et décodés par Node.

Les références sans effet remplacent temporairement le dye par une texture GPU
nulle ; deux textures scratch, 8 Mio Safe / 15,625 Mio Équilibré, détruites en
`finally`. Vitesse, dye et flame niveau 0 sont relus uniquement aux phases
explicites. Champs SHA-256 et temps simulé avant/après exacts ; nœud, boucle,
fond et visibilité restaurés. Aucun readback ajouté à une frame de l’app.

## Captures et lecture visuelle

Le pilote avec studio visible : 84 PNG, 16 répétitions A/A exactes. La campagne
sur plaques : **252 PNG**, six états, douze fonds/états, **48 A/A exactes**,
18 observations de champs avant et 18 après identiques. Le pilote reste une
preuve distincte et ne qualifie pas les fonds de la campagne finale.

Crops à 1:1, de gauche à droite : actuel, centré 0,4, centré 0,2, médian.

![Jet Safe à 3 secondes](images/jet-offset-safe-2026-10-11.png)

![Jet Équilibré à 3 secondes](images/jet-offset-balanced-2026-10-11.png)

Lecture des douze planches : Safe échange une partie du grain contre des
stries structurées, surtout avec le médian. Les contours et langues ne gagnent
pas de précision manifeste. Équilibré change peu à cette taille ; le panache
reste doux. Le fond clair comprime les contrastes après tone mapping.
C’est une lecture qualitative de captures, sans classement esthétique automatique.

Sur masque fixe du rendu actuel, fond sombre, Safe centré 0,2 réduit la
Laplacienne moyenne absolue de 1,26 à 1,41 fois, selon l’état. Cette métrique
mélange grain et détail réel : sa baisse ne suffit pas à qualifier l’image.
Équilibré centré 0,2 réduit la variation absolue entre graines de 0,428–0,507
à 0,195–0,219 niveaux 8 bits, mais ne crée aucun détail de transport.
Safe est spatialement stable pour toutes les variantes. La contribution
lumineuse moyenne change de moins de 1 % sur les trois plaques sombres.

## Coût complet explicite

Chrome 154, adaptateur Apple/Metal 3 non fallback. Trois tours en ordre alterné,
quatre variantes, 30 frames par fenêtre et huit frames de chauffe par variante.
**720 frames mesurées**, deux sous-pas de simulation par frame, éclairage,
particules et post-traitement inclus. Les timestamps indépendants encadrent les
soumissions sur la même queue ; leur intervalle inclut les creux de soumission.
Ce n’est ni un temps GPU actif pur, ni le FPS de l’app native, ni une SLA.

| Profil | Actuel | Centré 0,4 | Centré 0,2 | Médian |
| --- | ---: | ---: | ---: | ---: |
| Safe | 1,453 ms | 1,622 ms | 1,557 ms | 1,697 ms |
| Équilibré | 17,413 ms | 17,383 ms | 17,440 ms | 17,375 ms |

Médianes des trois moyennes de fenêtres. Safe actuel varie de 1,212 à
1,813 ms, centré 0,4 de 1,546 à 1,940 ms : dispersions qui ne permettent pas
une attribution fine. Équilibré est proche de 17,4 ms pour les quatre variantes.
Aucun gain de coût stable retenu. Champs de fin identiques pour tous les modes
et tours de chaque profil, mémoire renderer stable, marqueurs détruits ; aucune
lecture par frame. Les diagnostics de timestamps Three restent exclus du verdict.

## Décision et suite

Suivi : la vérification des contrôles confirme `transmittance`, dont le bornage
de domaine est déjà actif. L’hypothèse de longueur hors domaine ci-dessous est
donc écartée avant run GPU. L’[étude des pas et filtres](./FILTRE_LEGER_R2_2026_10_11.md)
livre ensuite une option manuelle ; elle ne promeut pas ces décalages.


Défauts conservés. Pas de nouveau contrôle sérialisé ni de promotion de prototype
R2b/R2c/R4a. L’expérience de décalage est close ; le problème de détail du jet ne
l’est pas. La prochaine hypothèse locale doit isoler la longueur réellement
échantillonnée dans le domaine et le nombre de pas utiles, à champs identiques,
avant tout changement du raymarch. Les branches existantes et leur coût NO-GO
restent documentés séparément. R0b devra viser le runtime final figé ; la gate
Windows/NVIDIA et la roadmap complète R0–R7 restent ouvertes.

## Reçus

- Avant : Portly `tmp_524d5c2f`, `validate:project`, exit 0.
- Pilote : `tmp_16e0dd10`, exit 0.
- Plaques : `tmp_069b6a16`, exit 0.
- Lecteur PNG puis coût : `tmp_c2d9249d`, exit 0.
- Lecteur indépendant timestamps/champs/mémoire : `tmp_3e263e37`, exit 0.
- Après : `tmp_25a88f28`, `validate:project`, exit 0.
- Les avertissements TSL inline `Fn` sont conservés ; aucune erreur GPU/device.
- Pas de nouveau build, de test natif des variantes ni de Windows exécuté.
- Contrôle final initial `tmp_35fa910c` : documentation/policy PASS, provenance refusée à juste titre (Node 26.5.1 dans la commande au lieu de Node 22.16.0 du build). Rejeu `tmp_2ed09ef3`, exit 0, avec Node 22 exporté pour toute la commande : provenance cab8 et 1012 fichiers du manifeste vérifiés ; aucune reconstruction du build.

Scripts : `run-jet-ray-offset-browser.mjs`, `fixtures/jet-ray-offset-probes.mjs`,
`review-jet-ray-offset.mjs`, `review-jet-ray-offset-cost.mjs`, sous `scripts/`.
Empreintes runtime avant/après :
`2b21ec254d6d9770a7526021467420c1be8ef47660676165a72efa4125d1ab76`, 356 fichiers.

`output/playwright/jet-ray-offset-2026-10-11/pilot-r1/report.json` : `d4b1fe6de4c7c089bf7883891727078aceb1637b1f5cbc439cce85ae874793d2`.

`output/playwright/jet-ray-offset-2026-10-11/held-r1/report.json` : `7cb0d572dcc571a2248a26755478376236ed09c3f2903293d99c772abf0446d6`.

`output/playwright/jet-ray-offset-2026-10-11/held-r1/review.json` : `8ad9e80fcbce484d7a6e8bb21593c7adde2ce64e40723fd092317def2acee31f`.

`output/playwright/jet-ray-offset-2026-10-11/cost-r1/report.json` : `e4e4a302add111e55d176a3425d8b93236d7f6ad6ea9139ca8c3412a7b0f290f`.

`output/playwright/jet-ray-offset-2026-10-11/cost-r1/review.json` : `bf7d8f77d9f85870f62475e83e2bb9161414781d25c0b977501e3b52ffe10572`.

Archive de protocole/reçus : `artifacts/jet-ray-offset-2026-10-11/protocol-r1`, index `66c7a84e82cb2e2e26b92fd19cbddf456500c045d9d1dba3bc0bb2a82b17f002`, 13 fichiers. Ce n’est pas un paquet autonome ; sources runtime qualifiées conservées dans `artifacts/look-resize-aa-2026-10-11/source-qualified-r1`.
