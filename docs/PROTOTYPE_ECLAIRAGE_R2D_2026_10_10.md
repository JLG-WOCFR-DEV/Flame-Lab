# Lumière du décor depuis le champ de gaz — prototype R2d

Date : 10 octobre 2026. Tranche isolée de la
[roadmap IA](./ROADMAP_IA_EFFORT_2026_10_10.md), issue de
[l’étude Fire Pro](./AUDIT_FIRE_PRO_2026_10_10.md).
**Prototype transitoire, désactivé par défaut.** Le lot R2d complet reste ouvert.

## Comportement

Les lumières historiques suivent les paramètres et l’enveloppe de chaque
émetteur, avec une couleur orange fixe. Le candidat échantillonne le champ
de gaz courant et réutilise la fonction d’émission du matériau volumétrique :
rampe ou blackbody, teinte, intensité et, quand disponible, optique de durée
de vie. Son RGB alimente les PointLight du décor et du volume via le
`colorNode` pris en charge par Three.js épinglé. Safe active alors ces lampes
également dans la passe de volume. Il ne change aucun champ simulé.

Il s’agit d’une **approximation artistique par lampes ancrées aux émetteurs**.
La mesure utilise les échantillons bruts du gaz : pas le bruit ni le warp
visuel du raymarch, pas une intégration du raymarch final. Le film de carburant
froid est exclu. La somme spatiale est divisée par le nombre d’échantillons et
pondérée par le volume du domaine ; une réponse saturante bornée règle la
force, en conservant la chromaticité. Ce calcul ne fournit pas une puissance
en watts, une irradiance physique, un bilan d’énergie ou une extinction.
Le jet interactif sans émetteur de scène reste sans lampe de cache ; sa
lumière de remplissage historique reste distincte.

L’échantillonnage de la lumière incidente 3D, l’occlusion lumineuse, un centre
de radiance mesuré et l’illumination indirecte restent à étudier. La couleur
partagée ne prouve pas une cohérence radiométrique du volume et du décor.

## Coût borné, horloge et retour arrière

Méthode : `gpu-resident-coarse-gas-radiance-lamps-v1`.
`engine.setFlameSceneLightOptions({enabled:true})` ouvre explicitement
l’expérience ; `{enabled:false}` restaure les lumières CPU et leurs layers,
puis remet leur portée à jour. Ce réglage n’est pas dans l’interface ni dans
les scènes. Les paramètres transitoires restent disponibles avant allocation.
`getFlameSceneLightStatus()` donne des métadonnées CPU, sans lire le GPU.

- Grille de mesure 32³ : **32 768 échantillons**, huit slots maximum.
- Chaque échantillon appartient à l’ancre active la plus proche ; les égalités
  prennent le slot inférieur. Tous les slots et blocs sont écrits.
- Premier dispatch : 512 groupes de 64, réduction RGB/compte par ancre ;
  scratch workgroup de 8 Kio. Second dispatch : huit réponses finales.
  Three.js regroupe les deux dispatches dans un appel compute.
- Trois buffers de capacité fixe : ancres 128 octets, sommes 65 536 octets,
  RGB final 128 octets. **65 792 octets de payload** ; cette somme n’est pas
  une mesure de VRAM et exclut uniforms, pipelines et scratch workgroup.
- Allocation seulement à la première activation. Les toggles réutilisent
  les buffers. La désactivation les garde bornés ; la destruction du moteur
  libère explicitement les buffers alloués et les nodes.
- Cadence par défaut : attendre au moins deux pas simulés de 1/120 s ; au plus
  une mise à jour par appel d’éclairage après les sous-pas. Aucun update dû
  seulement à une caméra ou une frame en pause. Gain 0–10, cadence 1–8 pas,
  réponse 0–2 s ; mémoire temporelle indexée par le temps simulé.
- Changement d’ancres, contrôles, domaine, loi optique, rewind, reset ou restore
  invalide la valeur. Le RGB CPU sert de fallback jusqu’au calcul valide.
  Une ancienne activation asynchrone ne gagne pas sur une désactivation plus
  récente. La fin tardive d’une activation après dispose libère ses ressources.

Aucun GPUDevice, volume, texture de simulation ou ressource React ajouté.
Les deux dispatches sont comptés dans le chemin rAF du moteur lorsqu’ils
s’exécutent. Aucun readback normal : ceux des preuves sont des phases
explicites de la campagne. Document de scène 6, bundle 2, API de test 10 et
export atlas v1 restent inchangés. Les exports avec ce cache ne sont pas qualifiés.

## Preuves et décision

Portly `tmp_8799987b`, 05:44:37–05:45:50 UTC : **exit 2, NO-GO de coût** ;
les contrôles numériques/lifecycle du rapport passent. Rapport :
`output/playwright/flame-scene-light/roadmap-2026-10-10-r8/report.json`.
SHA-256 : `76f08e5b55ec7f7b02b7da291d3a635dc80f7b43011d04dcc4a8119978fcf796`.
Sources runtime : `dff14806718184a3a37126eb87059096121f4f95538e36342c089baa3eb35fb9`.
Sources + fixtures : `7f577bfdf49ada679bd97e19e402aaf4a4e618ef58cffc036785a5fecc31df5c`,
identiques avant/après. Chrome 154 visible, Apple Metal 3 non fallback.

La fixture vérifie une ancre, huit octants de 4 096 samples, les égalités,
le changement direct de taille/centre, le gain nul, NaN/Infinity, la mémoire
au temps simulé, la caméra immobile et la cadence. Restore/reset invalident
la valeur ; retirer un slot le vide ; une désactivation récente gagne sur
l’activation ancienne et le dispose libère les buffers même après une
continuation asynchrone tardive.

Torche/Jet à 1 s, Nappe/Bois/Pièce à 3 s, sur Safe et Équilibré : **30 PNG**
off/on/off. Hashes dye/velocity/life identiques et retour arrière identique en
pixels. Huit scènes ancrées vérifient également palette, caméra, pose d’ancre,
source coupée avec gaz toujours chaud et reset vers zéro. Le changement de
pose est une preuve de cache à champs figés, pas une certification de collision
mobile. Le jet confirme sa limitation : zéro lampe de cache et image inchangée.
Erreur normalisée maximale face à la réponse double depuis les sommes GPU :
`|GPU−oracle| / max(1, |oracle|) = 3,502×10⁻⁷`. Le partage de couleur et la
réduction sont testés ; le réalisme ou la puissance physique ne sont pas certifiés.


Les 30 PNG effectivement reçus sont décodés par le garde. La moyenne des
écarts RGB en codes 8 bits sur toute l’image reste faible : safe/bois 0.081, safe/piece 0.253, balanced/bois 0.204, balanced/piece 0.243.
Cette différence de pixels ne prouve pas un meilleur rendu ; l’éclairage
propre des matériaux et le feu dominent encore ces prises.

Les avertissements du solveur et des dispatches vides restent archivés :
230 messages sur toute la préparation/campagne. **Aucun nouvel avertissement
pendant les dix activations**, aucune erreur GPU/page. La trace de diagnostic
Bois produit 22 avertissements préexistants avant le cache et zéro pendant
son activation ; le candidat corrige ses propres branches à retour implicite.

### Coût : défaut historique conservé

Protocole v4 : Torche sur deux grilles, cinq paires alternées off/on, 121
frames par fenêtre, deux pas d’horloge de 1/120 s par frame, mêmes champs et
horloge de départ. **2 420 frames, 20 fenêtres**. Chaque fenêtre est découpée
en phases explicites de 60/61 frames pour résoudre les marqueurs et le pool
render de 2 048 queries ; le pool compute est résolu à chaque fin de fenêtre.
Ces lectures appartiennent uniquement à la campagne. Le cache réalise deux
dispatches par frame active, soit 242 par fenêtre ; 244 queries compute
(activation + 121 lots) sont résolues, puis le compteur revient à zéro.
Les compteurs de mémoire Three restent identiques avant/après les fenêtres ;
ce constat n’est pas une mesure de VRAM.

Les marqueurs indépendants encadrent cache et rendu complet sur la même queue,
y compris les écarts de soumission CPU. Les champs restent figés : aucun
coût de simulation n’est inclus. Torche garde les budgets 40 pas / échelle
0,42 sur les deux grilles ; cette mesure ne qualifie pas les budgets complets
du profil Équilibré, le renderer desktop ou la matrice native finale.

Garde fixé avant mesure : médiane et chaque paire ≤ 1,10 ; coefficient de
variation par mode ≤ 0,20 ; Safe ≥ 55 FPS et p95 ≤ 20 ms pour la fixture.
Les intervalles rAF incluent les pauses de fin de segment : ce ne sont pas
les FPS de l’application en fonctionnement normal.

| Grille | Ratio médian candidat / référence | Pire paire | Verdict |
| --- | ---: | ---: | --- |
| Safe | 1,123 | 1,387 | NO-GO, médiane et paires |
| Équilibré | 1,008 | 1,157 | NO-GO, paire |

La fixture reste proche de 59,88 FPS, p95 18,4 ms. Cela ne lève pas le refus
de coût ni la qualification visuelle. **Aucune promotion par défaut ou dans
l’interface.** Le coût n’est pas inférieur de façon démontrée et l’effet des
lampes doit encore être calibré sur des receveurs neutres.

### Essais intermédiaires

Les essais intermédiaires sont conservés : r1 établit l’exécution GPU initiale ;
r2 a des fenêtres de coût dont l’horloge n’était pas réinitialisée ; r3 ne
résout pas les compteurs compute à chaque fin de fenêtre ; r4 est rejeté
par une attente erronée de 488 queries, contre 244 réellement observées.
Aucun de ces coûts intermédiaires n’est utilisé pour promouvoir le candidat.
r5 contrôle l’horloge et les queries compute ; ses queries render débordent
pendant les longues fenêtres. r6 ajoute les segments explicites 60/61 frames
et l’invalidation directe par les métriques de domaine. Il recueille des
avertissements de valeurs retournées implicitement dans les branches TSL ;
ces nouvelles branches sont corrigées avant le rejeu final. Ces essais restent
historiques, et le runtime est figé pendant chaque mesure. r7 rejette à tort les
avertissements du solveur préexistant : les traces localisent notamment
`VolumeFireEngine.ts:1186/1229/1335/1398`. La fixture Bois produit 22
avertissements avant activation, aucun pendant l’activation du cache corrigé.
Le garde final rejette les nouveaux avertissements de la phase d’activation,
tout en conservant les avertissements historiques dans le rapport brut.

## Validation du projet

`tmp_30205fcd`, exit 0 : modèle et garde CPU (26 corruptions), décodage
des 30 PNG, `validate:project` et `desktop:build` / typecheck. Le corpus
compressé conservé dans les fixtures est le rapport réellement reçu ; ses
tests ne réexécutent pas le GPU. Revue de réception SHA-256 :
`dc780e3eb83f4b90fd4c9ecb9c34330795c81e44d0c668809d3ae64b15c874b0`.
Build : `d29aa4095a7220b8dfb56bea2dc8b1cf0e8b99d2121c0fe2b2e1014edb2bed2e`,
54 outputs `ddfa249948e4c9ae7bdd883ce9b17b80ae52a0bef4f801125bb48ee5d5fd08a5`.
`tmp_fd46a12b`, exit 0 : empreinte des fichiers du build vérifiée et
démarrage Electron natif PASS (`volume3d` Safe, Apple Metal 3 non fallback,
runtime prêt sans perte de device). Ce smoke ne lance pas le cache actif,
ne fournit pas d’attestation exacte du renderer pour une campagne et ne
constitue pas une baseline de performance.
Les gros chunks et l’import dynamique/statique de `bakeCancellation.ts`
produisent des avertissements sans échec de build.

## Suite du lot

Le cas du jet, le positionnement des lampes par le champ, la calibration de
force et les receveurs neutres doivent précéder un réglage utilisateur.
La qualification doit inclure les budgets complets des profils, le coût avec
simulation, les exports, les autres profils, resize, changement de backend
et le build desktop. La matrice finale R0b et la gate rigide Windows/NVIDIA
restent ouvertes. Cette expérience ne modifie pas la chimie, les collisions
mobiles, le solveur, le domaine actif ou le port Slang 3D.

## Suivi du 11 octobre

Le [jet ancré actuel](./JET_ANCRE_ECLAIRAGE_R2D_2026_10_11.md) est testé
séparément du jet interactif sans émetteur de cette preuve : 176 PNG et 88 A/A,
RGB/champs exacts, contexte sans lampe analytique isolé. Sources 6d4b, aucune
qualification native/coût courant/export ni promotion déduite.
