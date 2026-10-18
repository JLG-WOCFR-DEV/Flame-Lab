# Pilote de transport du dye dans le jet Safe

14 octobre 2026, Europe/Paris. Le pilote du 13 octobre à 22:05 UTC montre que le chemin MacCormack existant modifie fortement l’état et le look du Jet Safe à trois secondes. La relecture des reçus passe dans sa portée ; le pilote ne justifie pas une promotion du défaut. Runtime **ace9/6334 inchangé**.

## Protocole

Chaque configuration repart du document natif Jet et de sa caméra, à temps zéro, dans un contexte Chrome/WebGPU neuf, Apple Metal sans adaptateur fallback. Le viewport navigateur est de 1 280 × 900, DPR 1 ; le canvas rendu est de **879 × 779**. Les contrôles du document donnent 128 pas demandés/effectifs et un renderScale de 0,42. Ce pilote utilise ces budgets, sans prétendre représenter tout le profil Safe.

Les deux chemins dye existants, semi-lagrangien et MacCormack, sont exécutés avec F1 désactivé puis activé. F1 est le modèle expérimental de durée de vie : durée de 1 s, sorties chaleur/suies/expansion et shredding à zéro, activeBox off. Le transport de la durée de vie garde son opérateur existant. Aucun nouvel opérateur GPU n’est introduit.

Le temps avance par sous-pas fixes de 1/120 s jusqu’à exactement trois secondes. Deux images sont prises sur des frames Three distinctes, simulation figée et seed de rendu fixe. Avec F1, le parcours est rendu classique, optique durée de vie, puis retour classique. Une cinquième exécution froide semi-lagrangienne/F1 off vérifie le replay.

## Résultats relus

| Preuve | Résultat |
| --- | --- |
| Configurations | Cinq exécutions reçues, aucune erreur du collecteur. |
| Images | 18 PNG relus par SHA-256 et pixels décodés ; neuf paires A/A exactes. |
| Retours optiques | Deux retours classiques exacts. |
| Conservation pendant les captures | 35 paires de hashes de sept champs canoniques exactes, horloge et caméra conservées. |
| Replay froid | Sept hashes et image classique exacts pour semi-lagrangien/F1 off. |
| Lifecycle | Cinq moteurs disposés et devices détruits selon les reçus. |
| Provenance | Source avant/après et courante `633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f` ; fichiers de protocole inchangés. |

À trois secondes, F1 off, la somme discrète de densité vaut 1 506,133 en semi-lagrangien contre 4 869,431 en MacCormack (**×3,233**). La somme de température vaut 9 049,668 contre 23 100,673 (**×2,553**) ; le maximum passe de 6,289 à 10,586. Ces sommes sans volume de cellule ni conversion physique ne sont pas des masses ou des énergies. Le moteur complet couple transport, sources, forces et pression ; ces écarts ne mesurent pas une erreur d’advection isolée.

La planche montre davantage de structures et un panache plus haut avec MacCormack. L’optique de durée de vie raccourcit la partie lumineuse ; grain, bandes et enveloppe sombre restent visibles. Cette lecture d’une image figée ne qualifie ni le mouvement ni le coût.

![Jet Safe à trois secondes, chemins dye et modèle de durée de vie](../artifacts/scene-dye-transport-2026-10-13/pilot-r1/contact-sheet.png)

## Commandes et portée

Collecteur : `node scripts/run-scene-dye-transport-browser.mjs --pilot`, Portly `tmp_4cdb9891`, sortie 0, 22:05:29–22:05:48 UTC. Lecteur indépendant : `node scripts/review-scene-dye-transport.mjs`, Portly `tmp_1e5ddce7`, sortie 0. Le premier lecteur a refusé une différence de représentation de caméra : le document possède un discriminant `kind`, la pose moteur ne le possède pas. La correction vérifie explicitement `kind = volume3d` et compare tous les champs de pose ; ce refus reste dans les logs.

Reçus : [rapport](../artifacts/scene-dye-transport-2026-10-13/pilot-r1/report.json), [relecture](../artifacts/scene-dye-transport-2026-10-13/pilot-r1/review.json), opérations dans `artifacts/scene-dye-transport-2026-10-13/operations/`. Les hashes sont reçus du GPU ; les payloads bruts ne sont pas conservés. La conservation porte sur sept champs canoniques, sans qualification de tout l’état GPU.

Torche, Équilibré, six secondes, mouvement à vitesse normale, coût complet, interface native, exports avec ces options et Windows/NVIDIA ne sont pas exécutés dans ce pilote. La suite est la comparaison de scènes existantes à dynamique caractérisée, puis mouvement et coût appariés. Le défaut, les presets, les formats et les contrats physiques restent inchangés.
