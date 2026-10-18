# Sources directionnelles R5a — 11 octobre 2026

Quatre recettes sont disponibles dans Bibliothèque → Sources : Jet animé,
Vortex, Impulsion et Fumée soufflée. Elles utilisent des primitives natives,
se chargent à froid en pause et se lancent avec le bouton de la recette.
Dans Sélection, le jet possède une origine et une direction locales, un
rayon, une longueur, une vitesse et un balayage facultatif. Les forces
nommées de la tranche précédente restent éditables dans Fluide.

Cette tranche applique la composition sources/forces étudiée dans
[l’audit Fire Pro](./AUDIT_FIRE_PRO_2026_10_10.md). Aucun shader, asset ou code
Fire Pro n’est intégré. La qualité visuelle globale, les performances
comparées et les gates de la [roadmap complète](./ROADMAP_IA_EFFORT_2026_10_10.md)
restent distinctes de ces preuves locales.

## Prévisualisation dégagée — reprise du 11 octobre

« Lancer la recette » replie le panneau flottant et transfère le focus au
bouton Bibliothèque. Entrée le rouvre et place le focus sur Masquer. Charger
ou recommencer conserve les commandes accessibles et remet la recette à
zéro en pause. La préférence de panneau replié survit au rechargement.

Build `e9f8376161cb308c62b9cd8d973f3e62c268553830d06736bfbe4945c559fca2` ; runtime `41b8d872f9a4cedbb6dd275bf1bcdd44eacfa608cdb3ac58338d0b188764c0ca` ;
sorties `f2e5e456f404b5e640455cee1d54ae51da657eb1176554e61d67b1d81717e5e9`. Un seul fichier produit modifié :
`src/components/volume-panel/VolumeEmitterLayers.tsx`. Aucun format de scène,
réglage de recette, solveur ou shader changé. Rollback : retirer le wrapper
local de lancement et rendre le callback d’origine au panneau.

Portly `tmp_0baf68fd` : `validate:project` avant, exit 0.
`tmp_00df81ab` : validation après, TypeScript, build natif et provenance,
exit 0. React Doctor `tmp_d2abffb0` / `tmp_54153628` : 84/100 avant/après,
trois avertissements antérieurs, exit 0.

Native `tmp_a9d77b30`, exit 0 : quatre recettes à 1280 px, jet au clavier
à 560 px, lancement/souris/Entrée, focus, réouverture sans changement de
temps, redémarrage à zéro et masquage manuel. La fenêtre de test autorise
560 px ; le minimum produit reste 840 px. Dix PNG sont reçus par
`BrowserWindow.capturePage()`, réellement décodés puis revérifiés
(CRC, décompression et SHA-256). Rapport :
`artifacts/source-preview-2026-10-11/native-r2/report.json`, SHA-256
`e3b056c87d91f22b0bb6b3cff8e466019116ec5b7e75dfb815c2fd73cdc594e1` ; revue Portly `tmp_4a9115a8`, exit 0,
`review.json`, SHA-256 `92e1733f945aa0e4cb0ee5d2bbbfe45f4dd76871a17615c845014e4a47a22a35`.
À 1280 px, le panneau de 280 × 460 px devient un bouton de 132 × 32 px ;
les captures montrent le départ du jet dégagé. À 560 px, les commandes
fonctionnent sans débordement, mais le cadrage coupe encore le bord gauche
du jet : cette largeur ne qualifie pas un cadrage artistique complet.

Le premier passage `tmp_c798b3ad`, exit 1, est conservé : les cinq cas UI
passaient, puis la métadonnée d’adaptateur était encore nulle après reload.
Le second attend sa publication ; aucun code produit changé entre passages.
Apple Metal 3, adaptateur non fallback, aucune perte de device ni erreur
console reçue. Ces contrôles ne mesurent ni FPS comparatif ni parité physique.

Les preuves de calibration/exports d2df/1a4d et de checkpoint/intégration b141
restent attachées à leurs builds. Comparateur de prises utilisateur, détail
du jet, matrice finale et Windows/NVIDIA restent ouverts. Les slots Look A/B
existants comparent des réglages de rendu sur les mêmes champs ; ils ne
constituent pas encore une comparaison de scènes/sources/forces différentes.

La [comparaison de prises R5a](./COMPARAISON_PRISES_R5A_2026_10_11.md) est
maintenant livrée sur le build ultérieur 1c91/903d. Le passage de prévisualisation
ci-dessus conserve son build historique.

## Contrat

La méthode `directional-emitter-source-v1` transforme l’origine locale par
la matrice monde de l’émetteur et normalise sa direction transformée. Rayon
et longueur sont en unités monde, indépendants de l’échelle de l’objet.
Le support est une capsule, avec falloff smoothstep de 15 % à 100 % du rayon.
La direction tourne autour d’un axe local selon
`amplitude × sin(2π × (temps-début)/période)`, méthode
`simulated-source-direction-sweep-v1`. Avant le début, la direction de base
reste active. La pause suspend ce temps simulé.

La vitesse est une relaxation bornée vers la moyenne pondérée des vitesses
de lancement : `alpha = 1-exp(-20 × dt × poids total)`. Elle se trouve dans
l’advection de vitesse existante, avant le sponge, les solides et la
projection. Densité et chaleur utilisent la même résolution atomique
partagée que les autres sources : `dt × poids × densité × 0,32` et
`dt × poids × température × 1,55`. Ce sont des réglages VFX prescrits,
sans calibration de combustion, de puissance thermique ou de débit massique.

Huit émetteurs maximum, un volume et un accumulateur partagés. Les points
existants restent alloués ; leur sampling de surface et leur ancienne graine
ellipsoïdale sont désactivés pour le jet. Aucun dispatch, texture de simulation
ou readback par frame supplémentaire n’est ajouté. Une source directionnelle
peut partager le resolve avec les outils et un autre émetteur de film de sol.
Un même émetteur ne combine pas jet, film ou bois.

Le balayage modifie seulement la direction. La géométrie ne bouge pas et
aucune revoxelisation par frame n’est ajoutée. Cette tranche ne certifie pas
les parois mobiles. Couper la source suspend la propulsion et l’injection ;
les champs continuent à évoluer. Cela ne constitue pas une extinction physique.
Désactiver le jet restitue les variantes historiques. Les variantes mixtes
sont créées à la première utilisation et détruites avec les ressources d’outil.

## Persistance

Writer et autosave **8**, lecteurs **1–7**, bundle **2**, lecteur de bundle **1**.
Les anciennes scènes ignorent la clé directionnelle réservée ; les forces
v7 sont conservées. Méthodes, bornes, clés et vecteurs unitaires sont validés
avant mutation/allocation. L’historique clone origine, direction et balayage.
La clé autosave 7 et les clés antérieures ne sont retirées qu’après une
écriture 8 réussie. Aucun asset ou chunk GPU supplémentaire.

Le restore logique est froid. La configuration réutilisable reste JSON 1
avec son bundle 2. Ce descripteur ne rend pas le checkpoint dynamique portable.
Voir [le format de scène](./SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md).

## Preuves locales reçues

- CPU : bornes et corruption, support capsule, rotation unitaire, calendrier,
  clones historiques, migration 1–7, forces 7 préservées, autosave 7→8,
  bundle 2 et surfaces réellement disponibles dans les primitives.
- Ordonnanceur : variante jet/forces, suppression du sampling, resolve unique,
  cache des quatre combinaisons film/outils et retour au graphe historique.
- GPU Chrome/macOS, sources figées : onze cas élémentaires, quatre mélanges,
  huit cas recette/profil Safe/Équilibré, 40 PNG reçus et décodés. Tolérance
  déclarée avant mesure : `0,0001 + abs(attendu)/1024`. Les variantes inactives
  reproduisent exactement les champs des nœuds historiques.
- Recettes : checkpoints à 1 et 2 s ; impulsion également à 2,5 s. Replays
  exacts de vitesse, dye, flamme et pression. Fumée froide sans chaleur,
  transform de l’objet inchangé, coupure suivie d’une évolution des champs,
  réimport logique à champs froids et destruction explicite moteur/device.
- Native : quatre recettes dans la boucle normale sans précompilation manuelle,
  réglages et refus de vitesse hors borne, annuler/rétablir, sauvegarde locale
  explicite puis restauration après reload. À 560 px, aucune largeur débordante
  et contrôles de 44 px ; le minimum natif 840 px est abaissé pour ce test.
  Six téléchargements reçus : stills, atlas et sidecar, configuration et bundle.
  Après bake, temps simulé et pixels du still sont identiques.

Build natif : `9faf459a6854feacef5a5937be2d250eea56557aae4877dbaf9e394ec6683ae7`.
Sources runtime : `dcda386b327b24f38b8b424893bb521567951a2ac437d1b0c989ef2c81c1f052`.
Sorties : `8f975bf45e721e34d545b6ee0558296de1c9d47015f64f923de98fc46cce73cb`,
58 fichiers. Build via Portly `tmp_04429989`, exit 0.

[Rapport GPU](../output/playwright/directional-sources-2026-10-11-r4/report.json)
et [rapport natif](../artifacts/directional-sources-2026-10-11/native-r4/report.json)
sont liés à ces sources et à ce build. La campagne est séquentielle via
Portly `tmp_988a4b0f` ; les régressions supplémentaires sont consignées dans
le journal d’exécution.

Les premières prises trop éloignées et trop rouges sont conservées dans
r2/r3. Les recettes finales ont un cadrage propre aux sources horizontales,
un look de feu plus chaud et un réglage de contraste pour la fumée. Cette
revue d’images ne remplace pas une comparaison visuelle indépendante avec
Fire Pro. Les premiers essais natifs ont exposé des défauts de synchronisation
ou de sélecteur dans le vérificateur ; le résultat final attend l’état moteur.

## Ouvert

Matrice finale native 8×2 sur ce build, cinq profils, longue séquence et
checkpoint de continuation propres aux sources animées, qualification du
consommateur externe et Windows/NVIDIA restent ouverts. La fumée froide
reste peu contrastée sur le studio sombre : une revue visuelle plus large
et les comparaisons de prises restent nécessaires. Aucun FPS/SLA, aucune
qualification physique ou des collisions mobiles n’est revendiqué. Les
preuves du 10 octobre et celles des forces sur `fee28554…` restent historiques.

## Régressions sur le même build

Portly `tmp_988a4b0f` termine avec exit 0. Le [rejeu natif des forces](../artifacts/authored-forces-2026-10-11/directional-regression-r1/report.json)
et le [parcours PNG par défaut](../artifacts/png-sequence-qualification-2026-10-11/directional-default-r1/report.json)
passent sur le build indiqué. Ce dernier reçoit neuf fichiers, dont 24 PNG
sur 12 s ; les annulations bouton/Échap/erreur restaurent l’état et ne créent
aucun fichier partiel. La lecture Blender reste une preuve historique distincte.

SHA-256 des rapports : GPU `8dabfc947f2508760113472f98a4f2f6629835f2f75dadc4ded3745148ad86d2`,
natif sources `2b07d6cbf2d6d556b8a590ff150513f70c205fb709964bdb41b5317bce241b13`,
forces `eb0bd42cd747d4f90b89bd954024ddafbc8005a4f11346a65318697ac9c9595a`,
PNG par défaut `fb4cee31cfd5b4b3f07d42ef0e164f616669001f20b105ecfdd559f1126cf454`.

Vérification finale via Portly `tmp_4b44995b`, exit 0 : `validate:project`,
typecheck et identité du build PASS ; manifeste régénéré, 964 fichiers vérifiés.
Une [archive des sources runtime et des campagnes](../artifacts/directional-sources-2026-10-11/source-fixtures-qualified/archive-manifest.json)
conserve 720 fichiers. Elle est une preuve de source, avec dépendances et
contexte du dépôt à fournir séparément ; ce n’est pas une application empaquetée.

## Suite R5b sur le build de provenance

La [qualification des séquences et checkpoints](./PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md)
complète les vingt cas sur cinq profils, quatre séquences longues Safe,
jet/fumée natifs et les imports Blender. Les preuves R5a de ce document restent
liées au build `9faf459a…`. Le checkpoint portable, la revue visuelle et les
matrices natives de profils/performance restent ouverts.
