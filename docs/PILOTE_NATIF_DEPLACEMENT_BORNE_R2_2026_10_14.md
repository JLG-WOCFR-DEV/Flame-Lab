# Pilote natif du déplacement visuel borné

14 octobre 2026, Europe/Paris. Le candidat de quatre cellules est exercé dans l’application Electron compilée : Jet Safe, MacCormack, durée de vie active. **12 PNG/six A/A, deux retours exacts et quatorze paires de hashes canoniques passent la relecture.** Le look reste mitigé, sans promotion. Le prototype est retiré et le runtime de référence ace9/6334 restauré exactement.

## Portée et résultat

Le [lot dans la boucle moteur QA](./MOUVEMENT_ET_COUT_DEPLACEMENT_BORNE_R2_2026_10_14.md) reste distinct. Ici, recettes et contrôles passent par les interfaces natives existantes. Une session utilisateur temporaire protège les données de l’application habituelle. Chaque capture compare original, borné et retour sur la même pause, le même état simulé et la même caméra.

| Cible | Temps natif observé | Prises | Retour | Champs |
| --- | --- | --- | --- | --- |
| 3 s | 3,266666667 s | Original/borné/retour, deux PNG chacun | Pixels exacts | Sept hashes identiques |
| 6 s | 6,300000000 s | Original/borné/retour, deux PNG chacun | Pixels exacts | Sept hashes identiques |

Le signal lumineux de durée de vie est actif dans les prises. Le sampler installé diffère effectivement dans les pixels ; optique, scattering et émission gardent leurs objets. Canvas 879 × 779, DPR 1, viewport 1280 × 900, grille 64 × 64 × 128. Contrôles et caméra restent les mêmes après les comparaisons. La reprise avec borne active avance de **1,133333333 s simulées**, puis le sampler et sa cache key retrouvent l’original. Cela ne qualifie pas une séquence continue ou un coût natif.

![Prises natives original, borné et retour](../artifacts/bounded-warp-native-2026-10-14/native-pilot-r2/native-pilot-comparison.png)

La planche a été vue : à 3 s, corps plus plein et stries réduites, mais traînées fines plus douces ; à 6 s, différence localisée. Grain Safe et bandes demeurent. Pas d’approbation finale de look ou de mouvement continu.

## Prototype et snapshots

Le probe possède un contrat diagnostique séparé v3. L’API habituelle reste v10 et les formats scène/autosave 9, configuration 1 et bundle 2 restent inchangés. La borne est désactivée au montage. Le probe se raccorde au scope de destruction existant ; aucune ressource de simulation dans React state, aucun callback de lecture volumique par frame. Seul le sampler de volume est remplacé, avec restauration explicite de son objet et de sa clé.

Les lectures sont des actions explicites en pause : velocityA/B, dyeA/B, flameA/B/source. Le probe réutilise le lecteur de snapshots du moteur. Une option diagnostique en pause conserve le R32F brut dans le même objet grille/stride/données ; le chemin historique garde sa promotion half par défaut. Les champs sont décodés en Float32, contrôlés finis et hachés : **39 845 888 valeurs normalisées lues** sur les quatre captures de champs. Sept buffers temporaires sont détruits par le lecteur à chaque action. Payloads bruts non conservés ; le rapprochement des hashes ne certifie pas tout l’état GPU.

## Refus conservés et builds

Prévalidation/sauvegarde tmp_e78381eb, sortie 0 ; React Doctor 85/100, trois signalements existants. Premier build tmp_176bb76a, sortie 1 : le contrôle d’architecture refuse mapAsync/copyTextureToBuffer directs dans le probe. La règle reste intacte ; lecture déléguée au snapshot existant. Build R2 tmp_749632c8, sortie 0, df2fed16/4696af05 ; React 85/100.

Démarrage du pilote tmp_4fcdff6e, sortie 1 avant ouverture : import TypeScript sous Node 22 sans le flag nécessaire. Reprise tmp_994fe91c, sortie 1 : le probe attendait un ArrayBuffer, alors que le lecteur retourne un objet structuré. Rapport d’échec conservé, aucune capture bornée reçue dans cette tentative.

Build R3 tmp_307d379a, sortie 0 : contrat grille/bytesPerRow/data vérifié ; scalaire marqué r32float. Build **8acd211643ded1f1bb0b89945ee436a05abc6e80a0dd6a111b25bd6f0b2d85fa**, sources **a3edfbbd170e0021e85175ba353eea1e9ffe63d3e47c126b024a5d268ae6f3b8**, sorties **64b50a48cbcc202cb5bf261266e4b5c95c5a18900f077c0057bf423357163e27**. TypeScript, projet, provenance et React Doctor passent dans leurs portées. React reste à 85/100 avec trois signalements.

Pilote tmp_b773c365 et lecteur tmp_540a90b7, sorties 0 ; identité du renderer attestée avant et après la campagne, aucune erreur navigateur/moteur dans le rapport passant. Planche tmp_de3a4bfd, sortie 0. Restauration tmp_e3c6408c, sortie 0 : quatre fichiers source/notices restaurés, module du prototype retiré, 62 fichiers dist restaurés ; 68 fichiers du snapshot R3 relus. Source **633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f**, build **ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d**, sorties **e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1** retrouvés exactement.

Reçus : [pilote](../artifacts/bounded-warp-native-2026-10-14/native-pilot-r2/report.json), [relecture](../artifacts/bounded-warp-native-2026-10-14/native-pilot-r2/review.json), [snapshot rejouable R3](../artifacts/bounded-warp-native-2026-10-14/operations/prototype-r3-snapshot.json), [restauration](../artifacts/bounded-warp-native-2026-10-14/operations/restored-baseline.json). Validation finale et archive sont consignées dans les opérations ; leurs résultats terminaux font foi.

## Décision et suite

Le pilote qualifie ce raccord natif et ses retours dans cette portée, sans promotion. Torche, Équilibré, SL, durée de vie off, mouvement continu, coût natif et exports/SDK du candidat restent ouverts. Suite R2 : matrice native à pauses appariées puis cycles normaux sur le prototype figé, avant une décision sur son maintien. Le coût QA précédent ne devient pas un coût natif. Windows/NVIDIA et gates physiques restent ouverts ; le mandat R0–R7 continue.
