# Raffinement des intervalles actifs du rayon — pilote R2

14 octobre 2026, Europe/Paris. Jet MC Safe à 3 s, vie neutre, optique active, champs figés. Une lecture au centre décide de subdiviser un intervalle en deux demi-segments ordonnés. **NO-GO de promotion dans ce pilote** : rendu proche du contrôle 80, bandes persistantes et coût dispersé sans gain démontré. Le runtime ace9/6334, le défaut, les presets et les formats restent conservés.

## Méthode et rollback

`scripts/fixtures/AdaptiveRayLightingModel.ts` est une dérivée QA du fork local Three.js r185 MIT, générée depuis son SHA-256. L’API publique `Loop` utilise une seule boucle de maximum deux fois le budget. Au centre de chaque intervalle, les samplers existants fournissent volume et optique. Le score artistique `max(densité,0) × 0,25 + max(extinction optique,0) + max(fuel,0)` est comparé à 10⁻⁵. Au-dessus, les positions 1/4 et 3/4 utilisent deux compositions homogènes de demi-longueur ; sinon le centre et ses lectures sont réutilisés pour l’intervalle entier. Jitter commun ±0,05 intervalle, normalisé par la valeur Safe pinée 0,4.

La détection au centre **peut manquer une structure fine entre les sites**. Ce n’est pas un saut de vide conservatif, une nouvelle extinction ou une adaptation de Fire Pro. Chaque intervalle raffiné coûte trois appels de chacun des deux samplers : détection, puis deux sites. À budget 40 : au plus 80 sites intégrés, mais **120 appels de volume et 120 appels optiques**, avant les terminaisons de rayon. Aucun compte de travail de tous les rayons de la scène n’est revendiqué.

Les samplers, scattering et loi d’émission gardent leur identité. Profondeur et coupure de transmittance sont conservées ; les contrôles, méthode de lighting, offset et clé de programme sont restaurés. Aucun import du produit ou readback par frame n’est ajouté. Les queries sont drainées avant destruction du device.

## Shader numérique et travail observé

Un cube synthétique partage le renderer/device réel. Trajet central de longueur 2, cible 33 × 33 RGBA32F linéaire, sans blending ni tone mapping. Source constante ou quadratique `1+z²`, extinction 0/0,2/2, masque synthétique vide/plein/slab stocké dans le canal fuel ; seuil 3 pour isoler ce masque. Les chemins sont centre 4, uniforme 8 et adaptatif 4.

**54 cas, 54 A/A, 108 pixels Float32 reçus**. Le lecteur CPU indépendant reconstruit sites et longueurs, puis compose avec `exp`/`expm1` en double précision. Erreur maximale **1,610201516 × 10⁻⁷**, borne fixe 3 × 10⁻⁶. Il s’agit d’une composition discrète, sans preuve de combustion ou d’intégrale exacte dans un milieu variable.

Neuf cas supplémentaires, neuf A/A, lisent un shader de compteurs au même pixel : détections/sites intégrés/appels du sampler de volume. Adaptatif 4 : vide **4/4/4**, plein **4/8/12**, slab **4/6/8**. Le contrôle uniforme 8 donne **0/8/8**. Ces observations sont limitées aux rayons synthétiques sélectionnés. Cible, matériau et géométrie sont chacun disposés une fois.

## Images et décision visuelle

Chrome/Apple Metal, grille 64 × 64 × 128 ; viewport 1 280 × 900, DPR 1 ; scène 879 × 779, volume 369 × 327. Cache classique off, vie 1 s neutre, optique 0,9/4 linéaire. Sept prises : original 40, original 80, 80 apparié, centre 40, adaptatif 40, original 128 et retour 40.

**14 PNG/sept A/A, un retour exact et une référence antérieure exacte, sept paires de hashes de champs**. Horloge et caméra conservées. La référence froide est l’original 40 du lot d’alignement antérieur, sans son candidat activé.

![Marches uniformes et raffinement actif](../artifacts/adaptive-ray-refinement-2026-10-14/pilot-r1/contact-sheet.png)

Planche relue : 80 et 128 atténuent le grain de 40 ; les stries du corps du jet restent visibles. L’adaptatif ressemble au contrôle 80 apparié et ne fournit pas un gain de détail décisif. Face à l’original 128, l’écart moyen absolu RGB est de 0,550 code pour l’original 80, 0,578 pour le 80 apparié et 0,591 pour l’adaptatif ; ces différences de pixels ne sont pas des scores perceptuels. Les champs figés ne prouvent pas le comportement en mouvement.

## Coût du rendu à champs figés

**12 fenêtres/480 frames**, trois tours alternant l’ordre original 40/80/adaptatif/retour. Pipeline de rendu complet, champs et temps fixes ; sept paires de hashes supplémentaires relues. Marqueurs GPU indépendants autour des soumissions ; readbacks aux fins de segments explicites de 20 frames. Les timestamps internes restent des diagnostics, sans somme utilisée comme coût.

Les spans moyens de queue sont 0,029–0,273 ms pour les références 40, 0,081–0,269 ms pour 80 et 0,331–0,351 ms pour l’adaptatif. La dispersion entre références encadrantes est importante. Ces spans incluent les gaps de soumission, ne mesurent pas un temps GPU actif isolé et **ne démontrent aucun gain causal**. La préparation de shader peut intervenir dans les fenêtres ; ce pilote ne certifie ni une simulation active, ni les FPS/SLA natifs, ni le coût en mouvement. Machine partagée.

## Exécutions et suite

Prévalidation `tmp_d61f583d`, pilote `tmp_22133dcf`, lecteur `tmp_bb52fc8e`, planche `tmp_f0e0d7d8` : sorties 0. Aucune erreur moteur/browser. Les validations finales, la provenance du défaut et l’archive sont consignées dans `operations/`.

[Rapport reçu](../artifacts/adaptive-ray-refinement-2026-10-14/pilot-r1/report.json), [relecture indépendante](../artifacts/adaptive-ray-refinement-2026-10-14/pilot-r1/review.json), [origine du prototype](../artifacts/adaptive-ray-refinement-2026-10-14/operations/prototype-origin.json).

Torche, Équilibré, six secondes, mouvement, UI native, exports/SDK et Windows/NVIDIA ne sont pas exécutés pour ce candidat. R2 et le mandat R0–R7 restent ouverts. Prochaine intention : localiser les stries dans les champs et leurs contributions de rendu, avec des coupes et probes explicitement déclenchées, avant un nouvel opérateur ou une hausse uniforme du budget. La gate Windows et les prérequis physiques restent inchangés.
