# Déplacement de rendu borné en cellules — pilote R2

14 octobre 2026, Europe/Paris. Jet MC Safe à 3 s, champs et optique figés. La copie du sampler sans limite est exacte ; les limites 1/2/4 cellules passent les coordonnées CPU/GPU et réduisent les stries. Les limites les plus basses perdent du détail. **La variante 4 cellules reste candidate à une comparaison plus large, avec look mitigé ; aucune promotion du défaut.** Runtime ace9/6334 conservé.

## Construction et intention

Le [générateur](../scripts/create-bounded-warp-sampler.mjs) extrait les blocs du sampler et le gain de fumée du [module courant](../src/volume/engine/volumeRenderOps.ts). Il conserve coarse gate, base sample, seuil de détail, canaux, bruit procédural, taper de bord, film et gain de fumée. Une seule intention change : borner le déplacement de lookup lié à la vitesse.

Pour le déplacement normalisé d = vitesse / taille du domaine × 0,15, la plus grande composante de |d × grille| définit la distance en cellules (norme L∞). Si elle dépasse L, un facteur commun min(1, L / distance) réduit le vecteur ; la direction est conservée avant le clamp à la boîte. La limite nulle est le témoin bypass, et null compile la copie sans limite. Le coefficient 0,15 reste un réglage artistique, sans calibration physique.

[Origine SHA-256](../artifacts/bounded-warp-sampler-2026-10-14/operations/sampler-origin.json) : source 74db341024b0e2d9…, sampler généré 63a60de607b73e5c…. Aucun code tiers nouvellement adapté. Le [sampler QA](../scripts/fixtures/BoundedWarpSampler.ts) est hors runtime. Les contrôles, caméra, horloge et sept champs restent identiques ; optique, scattering et émission gardent leurs objets. Le rollback réinstalle le sampler et la clé de programme originaux.

## Coordonnées et parité réellement exécutées

Chrome/Apple Metal, grille 64 × 64 × 128 ; viewport 1 280 × 900, DPR 1 ; scène 879 × 779, volume 369 × 327. MacCormack, vie de 1 s neutre, optique 0,9/4 linéaire, cache classique off.

Trois plans actifs z=76/78/80, **12 288 positions/2 975 gates actifs**, 15 vec4 par position, deux réceptions exactes par plan. Les buffers conservent samplers original/copied/1/2/4/bypass, optique, positions avant/après et vitesse/gate. Le lecteur indépendant valide les gzip, tailles, hashes et valeurs finies, puis applique une référence de coordonnées Float32 à partir des entrées GPU reçues.

| Variante | Déplacement maximal observé, cellules | Écart maximal CPU des coordonnées, cellules | Écart moyen de température à l’original |
| --- | ---: | ---: | ---: |
| Copie sans limite | 19,2000008 | 0,0000076294 | 0 |
| Limite 1 | 1 | 0,0000076294 | 0,13047 |
| Limite 2 | 2 | 0,0000076294 | 0,11142 |
| Limite 4 | 4 | 0,0000076294 | 0,06481 |
| Bypass | 0 | 0 | 0,15027 |

La borne CPU est fixée à 0,0002 cellule. Les contrôles original/copie et original/référence antérieure sont **exacts pour les quatre composantes** ; optique identique à la référence. Ces observations portent sur les positions sélectionnées et ce GPU. Elles ne certifient pas tous les rayons ou une frontière physique mobile.

## Images et compromis visuel

**28 PNG/14 A/A**, deux couples miroir/original, deux retours et deux références antérieures exacts. Sept paires de hashes de champs, caméra/temps conservés. Budgets 40 et 128, seed de rendu 202, deux frames Three distinctes par prise.

![Comparaison des limites et du bypass](../artifacts/bounded-warp-sampler-2026-10-14/pilot-r1/contact-sheet.png)

Planche relue : les stries du corps du jet diminuent avec les limites. À 1/2 cellules, le corps et certaines langues deviennent plus doux et uniformes. La limite 4 conserve davantage de structure, avec une silhouette et une luminosité changées. À 40 pas, le grain demeure ; à 128, le corps est plus lisse. Ce compromis justifie une comparaison Torche/Jet Safe/Équilibré avant une décision produit, sans approbation du look dans ce pilote.

Le proxy local de striation, dans la même région que le diagnostic antérieur, est un témoin de contraste, pas un score perceptuel :

| Variante | Proxy 40, codes | Proxy 128, codes |
| --- | ---: | ---: |
| Original/copie | 7,8681 | 3,3334 |
| Limite 1 | 2,6054 | 0,5250 |
| Limite 2 | 2,3466 | 0,6705 |
| Limite 4 | 4,7334 | 1,2754 |
| Bypass | 3,4163 | 0,4842 |

La borne du proxy est 2 ; toutes les variantes restent rouges à 40. Passer sous la borne à 128 n’approuve pas le détail, la silhouette ou le mouvement. Les champs sont inchangés : les différences de luminosité proviennent des positions et canaux lus, sans compensation ajoutée.

![Température du sampler sur les mêmes plans](../artifacts/bounded-warp-sampler-2026-10-14/pilot-r1/temperature-planes.png)

Couleur racine carrée normalisée sur un maximum commun annoncé, y monde vers le haut, nearest. Le changement de positions contribue aux structures visibles dans cette fixture. Il ne prouve pas que le déplacement soit l’unique cause de tous les grains, ni qu’une limite universelle soit correcte.

## Exécutions et suite

Prévalidation tmp_e076ef5a, pilote tmp_e0e5c8b4, lecteur tmp_10ea9ba2, figures tmp_d6f13a2d : sorties 0. Aucune erreur moteur/browser. Trois passes et trois attributs temporaires détruits ; queries drainées avant destruction du device. Validation finale et archive consignées dans les opérations. Les blocages de l’outil d’écriture ont été constatés avec fichiers absents et sans processus d’écriture ; la sauvegarde a été reprise avec Node, sans essai GPU relancé.

[Rapport](../artifacts/bounded-warp-sampler-2026-10-14/pilot-r1/report.json), [relecture indépendante](../artifacts/bounded-warp-sampler-2026-10-14/pilot-r1/review.json), [diagnostic antérieur](./DIAGNOSTIC_STRIES_JET_R2_2026_10_14.md).

Prochaine intention : limite 4 et témoins original/copied/retour sur Torche/Jet Safe/Équilibré à 3/6 s, en distinguant les chemins de transport existants, puis mouvement et coût complet si le compromis est retenu. Torche, Équilibré, six secondes, mouvement, coût, UI native, exports/SDK et Windows/NVIDIA ne sont pas exécutés ici. R0–R7, formats et gate Windows restent inchangés.
