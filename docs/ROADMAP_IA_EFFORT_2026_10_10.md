# Roadmap IA et effort

Date : **10 octobre 2026**. Mandat : **préparer puis exécuter** la
[roadmap Flame Lab R0–R7](./ROADMAP_FLAME_LAB_2026_10_10.md), enrichie par
l’[inspection Fire Pro](./AUDIT_FIRE_PRO_2026_10_10.md).
État courant : `0.6.6-alpha.3`. L’objectif reste ouvert tant que ses livrables
et gates ne sont pas prouvés. Le [journal d’exécution](./EXECUTION_ROADMAP_IA_2026_10_10.md)
distingue livré, testé, refusé, conditionnel et attente externe.

## Affectations

Ces modèles et efforts sont des recommandations pour ce dépôt, sans benchmark
des IA. L’exécution démarre dans le chat Codex courant ; une affectation dans
le tableau ne signifie pas qu’un autre modèle a été lancé ou que ses réglages
ont été modifiés. GPT-6.1 Sol est proposé pour l’intégration ; GPT-6 Astra pour
les décisions numériques et architecturales difficiles. `medium`, `high` et
`xhigh` sont disponibles. Conserver l’effort le plus léger qui passe la preuve.
Sources : [Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol),
[Astra](https://developers.openai.com/api/docs/models/gpt-6-astra),
[sélection des modèles](https://developers.openai.com/api/docs/guides/model-selection).

`medium` : contrat local fixé ; `high` : intégration, campagne ou lifecycle GPU ;
`xhigh` : décision touchant plusieurs opérateurs ou les bilans. S/M/L/XL sont
des charges relatives, sans délai promis. Une seule IA intègre un lot ; les
campagnes GPU sont séquentielles, avec sources figées pendant les mesures.

## Lots et preuves

| Lot | IA recommandée | Effort / taille | Livrable et preuve | Dépendance |
| --- | --- | --- | --- | --- |
| **R0a** | Sol | high / M | Références fixes, sources/build/renderer attestés, champs et images ; temps simulé et pixels réellement rendus. | État courant. |
| **R0b** | Sol | high / L | Matrice 8×2, cinq répétitions par cellule, exact-raf, GPU et mémoire : 80 fenêtres sur le build final figé. | R0a ; après les modifications runtime pour la certification finale. |
| **R0c** | Sol | high / L | Campagne rigide Windows 11 / Chrome / Edge / NVIDIA : warp, vitesse de paroi, conditions relatives et restauration. | Machine correspondante ; gate normative. |
| **R1a** | Sol | high / M | Torche/jet à temps fixe : off, durée de vie, sorties, expansion, shredding, combinaison ; checkpoints, images et coût. | R0a. |
| **R1b** | Sol | high / L | Nappe/Bois/Pièce calibrées sur plusieurs profils, coupure de source et refroidissement visuel. | R1a ; aucune promotion par défaut sans campagne. |
| **R2a** | Sol ; Astra si ambiguïté optique | high / L | Émission/absorption liées à la flamme, occupation et fallback des champs restaurés ; CPU, shader exécuté, images à champs figés. | R1a ; rendu actuel conservé. |
| **R2b** | Sol | high / M | Reconstruction ciblée, fumée séparée et champs simulés identiques ; détail, halos et coût. | R2a ; variante sans filtre. |
| **R2c** | Astra conception / Sol port | xhigh puis high / L | Rendu réduit avec profondeur ; géométrie devant/dans/derrière, caméra, resize, annulation, destruction et mémoire. | Diagnostic de coût rendu ; API Three.js pinée disponible. |
| **R2d** | Sol | high / L | Lumière volume/décor cohérente, cache borné/invalidation ; source mobile/coupée, stabilité, sans readback par frame. | Loi optique et recettes ; lot distinct de R2c. |
| **R3a** | Sol | high / M | Diagnostic des pertes transport/pression/rendu ; une expérience de mouvement mesurée. | R1 et diagnostics existants. |
| **R3b** | Astra conception / Sol port | xhigh puis high / XL | Multirésolution, multigrille ou advection-reflection : oracle, parité, convergence, collisions et rollback. | R0c et baseline ; tranches séparées, pas de port Slang 3D anticipé. |
| **R4a** | Astra couverture / Sol code | high / L | Bornes amorties dans une passe utile ; supports immobile/mobile/plein/bord/restauré, coût collecte inclus. | Diagnostic F6a ; dense conservé. |
| **R4b** | Astra / Sol | xhigh puis high / XL | Briques : marges, voisins, pool borné, pression, restauration et rollback dense. | Gain complet R4a démontré ; sinon décision NO-GO. |
| **R5a** | Sol | high / L | Scènes qualifiées, forces et recettes animées, comparaison de prises ; timeline, historique, schémas/migrations. | R1/R2 ; huit émetteurs maximum. |
| **R5b** | Sol | high / L | Séquences/flipbooks reçus et lus ; annulation/erreur restaurent scène et champs disponibles. | Recettes et rendu stabilisés. |
| **R5c** | Sol ; Astra contrat | high / L | Configuration et exemple Three.js avec renderer/device partagé ; assets, versions, champs transitoires et init annulée. | R5b ; bundle versionné, projet commun. |
| **R6** | Astra inventaires / Sol port | xhigh puis high / XL | Surface causale : stock/propagation/chaleur, oracle puis GPU ; bilans, non-négativité et état initial apparié. | R0c, R5 et gates numériques ; distinct de la réserve VFX. |
| **R7** | Astra preuves / Sol campagnes | xhigh / XL | Convergence/bilans longs 2D, eau/témoin ; qualification thermique/réactive 3D et limites publiées. | R6 et validations spécifiques ; CPU ne certifie pas GPU. |

## Ordre d’exécution

R0a → R1a → R2a → R2b → R1b/R5a/R5b ; R2c/R2d selon le diagnostic.
R0b est exécuté sur le build final figé. R0c doit être réellement exécuté sur
sa plateforme. R3/R4 restent isolés ; R5c/R6/R7 suivent leurs dépendances.
Ce mandat ne se réduit pas à la première amélioration visuelle.

Une expérience conditionnelle peut se conclure par NO-GO si la preuve le
justifie. Cela clôt cette expérience, pas les autres exigences. Une attente
matérielle est signalée ; aucun résultat Windows n’est déduit d’Apple Metal.
Les readbacks des campagnes sont explicites et ne migrent pas vers le rendu.

## Procédure

`npm run validate:project` avant/après chaque intention, puis typecheck/build
et tests adaptés. Collisions mobiles : `rigid-motion:check` et
`rigid-motion:behavior`. Valeurs persistées : migrations ; bundle : corruption.
Rendu : comparaisons à champs figés ; optimisation : coût préparation inclus.
Serveurs exclusivement Portly. Après chaque tranche, consigner fichiers,
commandes, empreintes, résultats bruts, non-exécuté et rollback. Régénérer et
vérifier le manifeste avant livraison. Auditer toutes les lignes avant de
déclarer l’objectif terminé.
