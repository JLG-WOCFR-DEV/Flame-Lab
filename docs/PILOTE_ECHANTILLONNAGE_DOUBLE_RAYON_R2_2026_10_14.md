# Deux sites par intervalle de rayon — pilote R2

14 octobre 2026, Europe/Paris. Jet MC Safe à 3 s, durée de vie neutre et optique active, champs figés. Deux sites ordonnés par intervalle sont comparés à une marche classique de budget identique. La composition passe les références numériques ; le rendu reste proche d’une marche classique de 80 échantillons, sans gain de détail décisif. **NO-GO de promotion du nouveau chemin dans ce pilote.** Runtime produit ace9/6334, défaut, presets et formats conservés.

## API et méthode

L’API publique Three.js r185 `Loop(count, ({i}) => …)` et `setupLightingModel` permettent une variante QA. `scripts/fixtures/RayPairLightingModel.ts` est généré depuis le fork local avec sa provenance SHA-256 ; les notices MIT sont mises à jour. Aucun import du runtime produit n’est ajouté.

Une seule boucle, bornée à deux fois le budget, conserve les sorties de profondeur et de transmittance. Chaque intervalle fournit deux évaluations du milieu et deux compositions homogènes de demi-longueur. Sites médiants : 1/4 et 3/4 ; sites Gauss : 1/2 ± √3/6. Le jitter commun est borné à ±0,05 intervalle. L’ancien offset Safe est normalisé avec sa valeur pinée 0,4 ; Équilibré utiliserait 1. La variante n’est **pas une quadrature Gauss exacte du transfert dans un milieu variable**.

Sampler de volume, sampler optique, scattering et loi d’émission restent les mêmes objets. Les champs, l’horloge et la caméra restent identiques ; seuls les sites et longueurs d’intégration changent. Rollback : méthode de lighting, offset, clé de programme et contrôles originaux restaurés. Pas de lecture de volume ou allocation de simulation par frame. Le maximum annoncé est une borne du code, sans compter les évaluations effectivement terminées par chaque rayon.

## Shader numérique réellement exécuté

Un second cube synthétique partage le renderer/device du moteur. Caméra centrée, trajet de longueur 2, cible 33 × 33 RGBA32F linéaire, sans blending ni tone mapping ; le pixel central du véritable shader est reçu deux fois. Source constante ou quadratique `1+z²`, extinction 0/0,2/2. Trois chemins de huit sites : marche médiant 8, quatre intervalles avec deux médiants, quatre avec deux sites Gauss. Source synthétique déclarée, sans loi physique de combustion.

**18 cas, 18 A/A exactes, 36 pixels float reçus.** Le lecteur indépendant calcule la composition discrète en double précision et l’intégrale de référence par formule homogène ou Simpson 8 192 segments. Erreur maximale face à la composition discrète : **1,610201516 × 10⁻⁷**, borne fixe 3 × 10⁻⁶. Cible, matériau et géométrie sont chacun disposés une fois.

Sur la source quadratique sans extinction, l’erreur rouge est 2,083318432 × 10⁻⁴ pour les médiants et 2,433856325 × 10⁻⁹ pour les sites Gauss. Avec extinction 2, l’erreur Gauss reste 6,159487852 × 10⁻⁵ : la composition par demi-segments demeure une approximation. Ces fixtures ne qualifient pas un milieu à extinction variable ou tout l’état GPU.

## Pilote Jet Safe

Chrome/Apple Metal réel, grille 64 × 64 × 128, viewport 1 280 × 900, DPR 1 ; scène 879 × 779 et volume 369 × 327. MacCormack, vie de 1 s à sorties neutres, optique 0,9/4 linéaire, cache d’émission classique off. Six prises : original 40, original 80, 80 à jitter apparié, 40 × deux médiants, 40 × deux Gauss, retour original 40.

**12 PNG/six A/A, un retour et une référence antérieure exacts**, **sept paires de hashes canoniques**, caméra/horloge conservées. La référence est l’original 40 du [lot d’alignement](../artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/report.json). L’alignement spatial refusé n’est pas activé ici.

![Comparaison des marches et paires à champs figés](../artifacts/ray-pair-quadrature-2026-10-14/pilot-r1/contact-sheet.png)

Planche relue : 80 échantillons réduisent le grain par rapport à 40 ; des bandes et du grain restent visibles. Les deux médiants ressemblent à la marche 80 appariée. Le lecteur de pixels trouve seulement **564 pixels changés, aucun de plus d’un code RGB**, entre ces deux contrôles ; la différence d’ordre arithmétique ne justifie pas un nouveau chemin. Gauss change 118 929 pixels face au 80 apparié, delta maximal 70 codes, moyenne absolue 0,387 code RGB. Cette différence ne fournit pas un score de qualité ; la planche n’établit pas un gain visuel décisif.

## Exécution et limites

Prévalidation précédente `tmp_113aad53` sortie 0, avant cette intention. Générateur exécuté puis syntaxe des scripts vérifiée. Pilote/lecteur **`tmp_702abfcd` sortie 0**, aucune erreur moteur/browser ; planche **`tmp_a7363763` sortie 0**, différences de pixels **`tmp_bb7a22be` sortie 0**. Nettoyage ordonné avec attente des queries avant destruction du device. Validation finale et archive consignées dans les opérations.

Reçus : [rapport](../artifacts/ray-pair-quadrature-2026-10-14/pilot-r1/report.json), [référence numérique et images](../artifacts/ray-pair-quadrature-2026-10-14/pilot-r1/review.json), [écarts de pixels](../artifacts/ray-pair-quadrature-2026-10-14/pilot-r1/pixel-comparison.json).

Torche, Équilibré, six secondes, mouvement, coût, interface native, exports/SDK et Windows/NVIDIA ne sont pas exécutés pour ce prototype. La décision refuse ce nouveau chemin dans le pilote ; elle ne clôt pas R2 ou le mandat R0–R7. La suite peut examiner un raffinement borné limité aux portions actives du rayon, face au contrôle classique 80 et avec son coût complet, sans nouveau transport ou physique avant les gates requises.
