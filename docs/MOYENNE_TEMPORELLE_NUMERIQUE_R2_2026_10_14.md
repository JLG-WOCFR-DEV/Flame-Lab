# Moyenne temporelle et stockage half

14 octobre 2026. Le prototype de moyenne temporelle passe une vérification numérique GPU sur l’adapter Apple Metal observé. Il reste dans les fixtures QA ; le runtime ace9/6334 et les réglages par défaut sont conservés. Le gain visuel sur les flammes et le coût en mouvement ne sont pas encore établis.

## Opérateurs comparés

L’AfterImage de Three.js r185 atténue l’ancien pixel, élimine son historique sous un seuil de 0,1 puis conserve le maximum avec le pixel courant. C’est une rétention des maxima lumineux. L’interface existante le nomme déjà « Denoise temporel (after-image) ».

La fixture remplace cette opération par une moyenne exponentielle convexe : courant × (1 − damp) + historique × damp. La première frame après initialisation, reset ou changement de taille prend directement le courant. L’historique utilise deux cibles possédées par le nœud et est détruit explicitement. Cette moyenne peut conserver une traînée pendant le mouvement ; son intérêt visuel reste à examiner.

## Preuves numériques

Huit séquences — frame unique, HDR constant, alternance, impulsion lumineuse, descente, seuil, reset et resize — croisées avec deux formats d’historique, trois coefficients et les deux opérateurs :

| Contrôle | Résultat reçu et relu |
| --- | --- |
| Cas et répétabilité | 96 cas, 96 paires A/A exactes |
| Frames de séquence | 3 288 ; warmup noir distinct |
| Lectures finales | 192 pixels RGBA Float32 |
| Écart maximal Float32 | 1,1920928955078125 × 10⁻⁷ |
| Écart maximal half, modèle observé | 0 |
| Destruction | 192 nœuds et matériaux de sortie, deux cibles d’entrée et deux de sortie, un matériau d’entrée |

Sur l’alternance 0/2 au coefficient 0,84, l’AfterImage finit à 2 et la moyenne Float32 à 1,0828529596. Cela vérifie la différence entre les opérateurs sur cette séquence ; ce n’est pas une mesure du grain d’une flamme.

## Refus initial et conversion de stockage

La collecte initiale reçoit ses 96 cas sans erreur navigateur/GPU. Son lecteur nearest-even refuse l’alternance half à 0,84 : écart 0,001953125, au-delà de la tolérance 0,0009852265625. Le rapport, le protocole et le lecteur initial sont conservés.

Une sonde séparée écrit des valeurs signées dans une cible half sans historique, puis les relit via une cible Float32. Elle reçoit 44 cas, 88 pixels et 352 canaux : les conversions observées correspondent exactement à l’arrondi vers zéro ; nearest-even diffère sur 42 canaux. Le modèle de stockage est donc identifié indépendamment des séquences de moyenne.

Le lecteur v2 reprend les données initiales avec ce modèle observé et les mêmes tolérances. Il ne généralise pas cet arrondi à tous les adapters. WGSL autorise le choix entre les deux valeurs représentables adjacentes lors d’une conversion non exacte ; cela ne certifie pas à lui seul un comportement universel des cibles de rendu. [Spécification WGSL](https://www.w3.org/TR/WGSL/#floating-point-conversion).

## Exécution et portée

- Prévalidation : tmp_ef6020b5, exit 0, validate:project, typecheck et provenance.
- Collecte/lecteur initial : tmp_3479447d, exit 1 du lecteur ; données reçues.
- Sonde de stockage : tmp_02753d4e, exit 0.
- Lecteur observé v2 : tmp_9fe1c923, exit 0.

[Relecture](../artifacts/temporal-mean-grain-2026-10-14/numeric-r1/review-observed-v2.json), [collecte initiale](../artifacts/temporal-mean-grain-2026-10-14/numeric-r1/report.json), [sonde sans historique](../artifacts/temporal-mean-grain-2026-10-14/storage-r1/report.json). Les reçus terminaux et logs Portly sont conservés dans operations.

Un seul device existant est utilisé. Les lectures de pixels sont limitées aux phases QA ; aucune lecture volumique par frame, aucun import dans l’app et aucune mutation de simulation ne sont ajoutés. Le moteur est détruit, les queries drainées puis le device détruit. Aucun changement de format de scène ni promotion du prototype.

## Prochaine tranche

Le décalage de rayon Safe est stable : une moyenne de frames identiques ne suffit pas à éliminer un grain fixe. La prochaine comparaison doit isoler référence statique, décalage temporel seul, décalage avec moyenne et AfterImage existant, sur Torche/Jet et à budget de rayon constant. Comparer ensuite arrêt de source, mouvement de caméra et reprise pour vérifier les traînées et resets, puis le coût complet.

Décision de promotion seulement après gain de détail lisible, mouvement normal relu, rollback exact et coût mesuré. Look, intégration native, exports du candidat, Windows/NVIDIA et qualification physique restent ouverts.
