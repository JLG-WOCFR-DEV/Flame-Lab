# Scènes guidées dans un hôte Three.js — R5c

Lot du 12 octobre 2026, runtime principal **db3b/a188 inchangé**.
Les configurations réellement reçues de Nappe, Bois et Pièce sont chargées
sur les cinq profils dans un renderer/device partagés. Aucun document de
scène synthétique ou ancien checkpoint ne remplace ces quinze entrées.

## Résultats

**PASS : quinze couples**, import en pause à champs froids, 360 pas fixes
jusqu’à trois secondes, réexport et second replay. Les hashes de sept champs
GPU niveau 0 correspondent : dye, velocity, pressure A/B, flame A/B/source.
Soit **105 paires de hashes**, obtenues par readback aux phases explicites.
Les payloads GPU bruts ne sont pas conservés ; la revue ne prétend pas les
redécoder hors ligne. Les hashes ne qualifient pas tous les champs ou mips.

Les états CPU eau/stock/chaleur du film et les réserves par bûche sont
comparés après redémarrage et replay. Nappe et Bois consomment leur réserve
VFX pendant les trois secondes ; Pièce garde ses collisions statiques ready.
Aucune conclusion de combustion ou de bilan physique n’en découle.

75 PNG sont reçus et décodés : deux images A/A du premier replay, deux du
second et une de l’hôte après retrait. **30 A/A et 15 comparaisons de replay**
sont exactes. Les glTF reçus dans les quinze bundles réexportés gardent nom,
taille, sélection et checksum attendus. Le document redémarre à zéro, en pause,
sans champs transitoires transportés dans le bundle.

Les gardes vérifient préannulation, schema invalide, checksum corrompu,
annulation aux trois phases, lease exclusive et boucle de l’hôte conservée
pendant une destruction attendant le GPU. Trois tours de création/retrait
sur les trois scènes Safe stabilisent le nombre de buffers après warm-up ;
textures natives libérées et absence de double destruction dans le tracker.
Ce tracker ne mesure pas la mémoire du driver ou la VRAM exhaustive.

Trois parcours Safe de l’exemple compilé passent aussi : fichiers natifs via
l’input, lecture au-delà de trois secondes, deux téléchargements et réimport,
version rejetée sans toucher l’effet/caméra, annulation durant un compute
réel, retrait différé et décor conservé. Layout 1100/560 px et focus vérifiés.
Les modèles reçus et réexportés sont relus. Les collecteurs de ce parcours
compilé commencent après le bootstrap Torche ; la fixture SDK collecte dès
la création du device. Warnings conservés.

## Identités et exécution

- Runtime : `a188e48c703b41c66e74839be6a2e070e71c5b4211f67ae87fe039f2641381c4`.
- Build natif : `db3b82f32f6de02cd888fb44c77cc564de61e5e5e3517c278446cc256daba4e6`.
- Exemple compilé : 47 fichiers, `1c8759f643e87cd93e97d61e6ef326e8559448d0f3e9a9cf164610d2152b45ac`.

Portly : `tmp_7512643c` validation avant, `tmp_8a082437` pilote Safe,
`tmp_824ca8c9` revue du pilote, `tmp_b26f671f` quinze cas/revue et
`tmp_c9dbe41e` trois consommateurs compilés, tous exit 0. Le serveur compilé
`tmp_cbb462b2` est fermé après les parcours. Les journaux sont conservés
au fil de l’exécution dans `artifacts/native-guided-integration-2026-10-12/operations`.

Deux erreurs de préparation restent consignées : `tmp_f7619364` échoue avant
le navigateur sur un parent de dossier absent ; le runner crée ensuite ce
parent sans écraser le dossier de sortie. `tmp_ac76b74d` échoue avant la revue
sur un import Node avec extension omise dans les defaults de l’application ;
le nouveau lecteur utilise les contrôles complets du document natif.
Ce sont des corrections des outils QA, sans correction runtime revendiquée.
Les anciens lecteurs/fixtures et leurs preuves restent conservés.

[Rapport SDK](../output/playwright/native-guided-integration-2026-10-12/full-r1/report.json),
[revue](../output/playwright/native-guided-integration-2026-10-12/full-r1/review.json).

## Limites et suite

Les caches expérimentaux, la fidélité de l’alpha des décors, l’esthétique
finale, le coût complet et Windows/NVIDIA restent ouverts. Les réserves sont
VFX ; arrêt d’émission et extinction physique restent distincts. Le checkpoint
portable et les lots numériques R6/R7 ne sont pas clôturés par ce résultat.
Les formats scène/autosave 8, configuration 1, bundle 2 et API 10 sont conservés.
Le mandat R0–R7 reste actif.

SHA-256 du rapport SDK : `2743c8b41c7fd8ff595815781a1377212cc682c9e74315e8a4fac0ac763b4e1f`.
SHA-256 de la revue : `29764c24931c5277fda62d0d2ae6485d52a3b596e8bd26bcbdcb81b9360b0693`.
Lecteur : `591bc85a061046fe7ed227954ae0bd8caa3c50a34237b3102c644ccba494f3eb`.

Validation après : `tmp_6ebac1cb`, exit 0 à 03:35:22 UTC ;
`npm run validate:project` et `npm run build-provenance:check` PASS.

Archive : [evidence-qualified-r1](../artifacts/native-guided-integration-2026-10-12/evidence-qualified-r1/archive-manifest.json),
719 fichiers hors index, tous relus ; SHA-256 de l’index
`2a744ee2b9445f474f57f2fc8674bcd3a852a5d82e57f640579b868906da1e1a`.
Portly `tmp_730037aa`, exit 0. Les 763 fichiers de la référence runtime
sont relus. Snapshot antérieur au pointeur ; sans paquet autonome.
