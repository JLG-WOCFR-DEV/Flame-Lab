# Transport, pression et confinement — R3a

Date : 10 octobre 2026. Exécution du diagnostic et d’une expérience de
mouvement de la [roadmap IA](./ROADMAP_IA_EFFORT_2026_10_10.md).
Le réglage existant de confinement reste **zéro par défaut**. Aucun nouveau
solveur, champ persistant, contrôle UI ou readback normal n’est ajouté.

## Question et protocole

Le manque de petites structures peut venir de la source, du transport, de
la pression ou de l’image. Cette campagne conserve les champs décodés réellement
reçus et sépare les opérateurs avant de comparer une trajectoire entière.
Elle porte sur Torche/Jet, Safe 64×64×128 et Équilibré 80×80×160, avec les
budgets réels de chaque profil : pression 2/4, raymarch 40/56, échelle 0,42/0,7,
et leurs réglages de débruitage/bloom. Les collisions et F1–F5 restent désactivés.
Les dimensions monde, caméras, temps et contrôles sont archivés.

1. Depuis un état nul : captures à 0, 1/120, 1, 3 et 4 s. La première capture
   après un pas observe l’injection initiale ; elle n’isole pas toutes les forces.
   La source est coupée à 3 s. L’arrêt de source ne signifie pas extinction.
2. À 1 s : sauvegarde native de sept textures, suspension de la poussée,
   poids, turbulence, damping, dissipation, cooling et vent pendant le diagnostic.
   Transport de vitesse seul avec les conditions de bord existantes (lift relevé à 0
   sur les quatre cas, sponge conservée) ; confinement
   isolé 0,25 depuis exactement la même vitesse transportée.
3. Une divergence, puis budgets Jacobi 2/4/8/16/32. Avant chaque budget,
   pression initiale restaurée et RHS effectivement relus et comparés par SHA.
   Projection et transport des scalaires sont mesurés. Les sept textures et
   uniforms sont restaurés dans `finally`, avec vérification des champs canoniques.
4. Même état simulé : image au budget du profil, deux fois plus de pas de rayon,
   cible de rendu 1,5× plus grande. Les champs restent inchangés. Ces variantes
   ne servent pas à attribuer au mouvement ce qui change seulement dans l’image.
5. Trajectoires appariées : confinement 0 contre 0,25, depuis le même état nul,
   avec pas fixes de 1/120 s et ticks renderer frais. Deux dispatches supplémentaires
   par pas sont contrôlés. La coupure et l’état tardif sont inclus.

Les lectures GPU sont des phases explicitement déclenchées de cette campagne,
avec staging détruit en `finally`. Aucun lecteur n’est installé dans la boucle
interactive. Format fin autorisé : RGBA16F ou R32F ; grille ≤ 2 millions de voxels,
staging individuel ≤ 128 Mio. Les champs sont convertis en Float32, compressés,
reçus sur disque et munis d’un SHA pour les octets décodés et pour le gzip.

## Ce que mesurent les nombres

Les dérivées sont centrales, sur la vitesse collocée décodée, avec distances
anisotropes. La zone intérieure [0,12 ; 0,88] évite l’atténuation directe du bord
et son stencil voisin. Le bilan global garde le bord ; le distinguer de la
zone intérieure évite de nommer tout l’écart « diffusion du transport ».

Énergie de vitesse et enstrophie sont des **proxies à densité unité**, sans
masse physique ni puissance. Les gradients et laplaciens sont des indicateurs
de structure ; ils ne certifient pas la qualité visuelle. Le nombre de Courant
est publié ; la borne expérimentale n’est pas une preuve de stabilité.

Le résidu de pression est recalculé sur l’opérateur dense à six voisins, avec
clamp nearest des bords et jauge additive retirée pour le RMS de pression.
Il correspond à la fixture sans collisions, pas à l’opérateur cut-cell variable.
Les PNG reçus sont décodés ; leur laplacien de luminance mélange détail et bruit.
Les essais CPU analytiques (constante, rotation, divergence, grille anisotrope
et jauge) valident les métriques, sans certifier un shader.

## Garde fixé avant mesure

Pour l’expérience 0,25 : enstrophie à 3 s ≥ 1,05× la référence, énergie proxy
et Courant ≤ 1,10×, Courant absolu ≤ 4 ; valeurs finies et non négatives.
Ces bornes sont heuristiques pour les fixtures. Elles n’autorisent aucune
promotion physique ou visuelle sans les autres preuves.

Coût complet : cinq paires alternées par cas, 121 frames/fenêtre, deux sous-pas
fixes par frame ; même scène réinitialisée et état à 1 s avant chaque fenêtre.
Cache de renderer chauffé jusqu’à 4 s pour les deux modes, y compris le
chemin après coupure. Fenêtres divisées en segments de 60/60/1 frames pour borner les
queries de rendu, resolution compute en fin de fenêtre. Marqueurs indépendants
sur la même queue autour simulation + éclairage/particules + rendu/post-traitement,
y compris les écarts de soumission CPU. Les sommes du pool Three sont des
informations de diagnostic, jamais un coût additionné.

Ratio médian et chaque paire ≤ 1,10 ; coefficient de variation ≤ 0,20 ;
Safe ≥ 55 FPS et frame p95 ≤ 20 ms dans la fixture ; compteurs de ressources
stables. Les champs finaux doivent se reproduire entre les cinq répétitions
d’un mode. La fixture exclut React et le catch-up adaptatif : aucun SLA de
l’application native ou de la plateforme Windows/NVIDIA n’en est déduit.

## Résultats reçus et décision

Campagne finale `tmp_93579762`, 06:45:21–06:51:41 UTC, driver exit 0 :
les deux sous-campagnes terminent avec le code **2 de NO-GO**, sans erreur
GPU/page. Diagnostic numérique et restauration PASS ; **aucune promotion**
du confinement 0,25. Le driver accepte explicitement le code 2 : son code 0
ne transforme pas la décision du candidat en PASS.

| Cas | Enstrophie conservée par transport, zone intérieure à 1 s | Confinement : écart à 3 s | Ratio médian du coût | Pire paire | Coût |
| --- | ---: | ---: | ---: | ---: | --- |
| Torche Safe | 92,02 % | −3,25 % | 1,043× | 1,079× | admissible dans la fixture |
| Jet Safe | 93,11 % | +2,20 % | 0,958× | 1,435× | NO-GO, paire hors seuil |
| Torche Équilibré | 93,16 % | −6,29 % | 1,098× | 1,117× | NO-GO, paires hors seuil |
| Jet Équilibré | 93,79 % | +2,16 % | 1,063× | 1,065× | admissible dans la fixture |

La perte dans la zone intérieure pendant ce sous-pas vaut **6,2–8,0 %**.
Le bilan incluant le bord perd 12,5–13,6 % ; ces deux nombres ne doivent pas
être confondus. La projection retire seulement environ 0,07 % d’enstrophie
supplémentaire dans les états capturés. Cela oriente une prochaine expérience
vers le transport des vitesses, sans prouver une cause générale sur les scènes.
Le résidu de pression décroît avec les budgets : Torche Safe 0,08795 → 0,04375
entre 2 et 32 itérations, Jet Équilibré 0,20168 → 0,06608. La projection ne
converge donc pas exactement et les itérations ne sont pas promues globalement.

Le confinement isolé apporte peu ; la trajectoire entière n’atteint le gain
préfixé de +5 % dans aucun des quatre cas. Le retour arrière demeure 0.
Toutes les valeurs capturées sont finies, densité/température/fuel non négatifs ;
Courant maximal du candidat à 3 s : 1,15–3,144. Ces nombres n’établissent
ni une stabilité universelle, ni une énergie physique conservée.

![Mesures reçues R3a](../artifacts/flame-motion-study-2026-10-10/results.png)

Coût complet : **4 840 frames, 40 fenêtres, 40 PNG finaux**, cinq paires
alternées par cas. Champs finaux identiques entre répétitions d’un mode ;
484 dispatches supplémentaires par fenêtre pour le candidat ; compteurs
renderer de ressources stables sur les quatre cas. Safe observe 59,88 FPS
et p95 18,3–18,4 ms dans cette fixture à deux pas fixes par frame, sans React
ni catch-up ; ce n’est pas une certification de fluidité native.

Revue de prises Torche/Jet et des trois budgets de rendu à champs figés :
aucun gain visuel net du confinement. La flamme Torche est petite dans le
cadrage et le débruitage Équilibré masque du détail ; ces images ne qualifient
pas les langues fines. La comparaison rapprochée et temporelle reste requise
avant une modification produit du mouvement ou du rendu.

## Traçabilité et contrôles

Runtime mesuré : `dff14806718184a3a37126eb87059096121f4f95538e36342c089baa3eb35fb9`.
Sources identiques avant/après chaque campagne, Chrome / Apple Metal 3 non fallback.
Les sources de fixture exactes sont conservées dans
[`artifacts/flame-motion-study-2026-10-10/`](../artifacts/flame-motion-study-2026-10-10/README.md).
Les nouveaux scripts npm et les gardes CPU renforcés après réception changent
l’empreinte des sources du paquet ; ils ne sont pas rétroactivement attribués
à la campagne GPU. Aucun shader ou code de l’application n’a changé ici.

| Preuve | Rapport JSON SHA-256 | Sources runtime + fixture |
| --- | --- | --- |
| diagnostic r4 | `aefb0b20e2256aac15d964e7eede614d01392be4e05fe1c67666398f89527607` | `fbbd5eb812a9131a761e868433d22285bdf3249f144a3c8ba1468f691084777a` |
| coût r2 | `e8799124f85d027ad7b895b8fe8e89d8fd41f04660d45e2fdaed35c3f5f95086` | `1c061afcb0e92e49ac0ff76c18e929af5d79bc4b48f9795b449f0408343ee7dd` |

Rapports : `output/playwright/flame-motion/roadmap-2026-10-10-r4/report.json`
et `output/playwright/flame-motion-cost/roadmap-2026-10-10-r2/report.json`.
`tmp_eae39287`, exit 0 : lecteur indépendant, **212 fichiers de champs et
92 PNG** décodés, SHA gzip/octets décodés vérifiés, métriques/résidus recalculés
et timestamps indépendants contrôlés. SHA des revues reçues :
`5f33d9b062a9f2394fb8b2c7831b9d4adcaaacf784a971765008b9cb8e02400a`
et `53f0413e87b9d344a5e0c28595b51584f503105deca2a0852a1e07bcb38d93cc`.

Tests CPU analytiques et **37 corruptions** de rapports gelés passent :
phases manquantes, source modifiée, fallback, RHS/pression différents,
restauration, formats, horloge/coupure, valeurs invalides, dispatches,
timestamps, répétabilité et ressources. Ce rejeu CPU n’exécute pas de shader.
Les rapports complets gzip sont conservés dans `scripts/fixtures/`.
La validation projet avant modification passe (`tmp_39832753`).
`tmp_caa2cb79`, exit 0 : `flame-motion:behavior`, `validate:project` et
`desktop:build` passent avec le typecheck complet. Build
`0b0b8c8ad4be7c4c39eb4f0fe034aab4917c33316a4180df52e319e6ea5a38ef`,
sources `697e0a3a1fa07b43039e616b50a2801f6f37d2c861efdc38ad33e37c8d9015b2`,
54 outputs `65b9e7f1de0a421c63fba13266e3c81dc94c5cdf9b6bfbcad57298728e0c8a5c`.
Avis de chunks volumineux et import dynamique inefficace de `bakeCancellation.ts`
conservés. Aucun React modifié, pas de nouveau scan React Doctor annoncé.
Le graphique reçu est généré avec Matplotlib et inspecté (`tmp_9b51d218`, exit 0) ;
l’environnement Python fourni n’avait pas Matplotlib, un environnement temporaire
est utilisé, sans dépendance de l’application ajoutée.
`tmp_9346a707`, exit 0 : identité locale des fichiers du build et hashes de
54 outputs contrôlés ; démarrage natif Electron Safe/Volume3D réussi,
Apple Metal 3 non fallback, runtime prêt et aucune perte de device observée.
Ce smoke n’atteste pas l’identité exacte d’un renderer de campagne et ne
certifie pas la performance native. La matrice finale 8×2 et la gate
Windows/NVIDIA restent ouvertes. Le manifeste source est régénéré lors
de la clôture documentaire de cette tranche.

Avertissements reçus : 98 diagnostic, 100 coût ; 94 avis TSL inline Fn dans
chacun, quatre dispatches nuls dans chacun et **deux dépassements du pool
Three de rendu dans le coût**. Les timestamps indépendants propres à la
campagne restent complets et valides ; le pool Three est diagnostic et
n’entre pas dans le garde. Aucun PASS du pool ni absence d’avertissement
n’est annoncé. Les sources exactes permettent de les reproduire.

Essais intermédiaires conservés : pilote numérique PASS / candidat NO-GO ;
corpus r1 rejeté par le nom d’archive camelCase, r2 accepté mais remplacé
par r4, r3 rejeté par une métadonnée de bord absente. Coût r1 valide mais
préchauffage incomplet à la coupure : une allocation de programme/uniform
sur Torche, pas de croissance de texture. Le coût r2 couvre ce chemin,
avec compteurs stables. Ces essais ne sont pas silencieusement effacés.

Rejouer avec un serveur sain **géré par Portly** sur 5199 :
`npm run flame-motion:behavior`, `npm run flame-motion:campaign`,
`npm run flame-motion:cost`. Les lecteurs de preuves prennent le dossier reçu
comme argument ; le graphique se régénère depuis ces rapports avec
`scripts/plot-flame-motion-study.py`. Ce dernier reste une analyse hors runtime.

## Suite

R3b conserve ses dépendances de baseline et de gate Windows/NVIDIA. Une
projection multigrille ou une advection-reflection n’est pas introduite ici.
La valeur 0 demeure le retour arrière du confinement. R1/R2, R4, R5 et les
inventaires/qualifications R6/R7 gardent leurs travaux et gates propres.

`tmp_40f4c664`, exit 0 : validation projet après réconciliation documentaire,
manifeste source régénéré et vérifié, 910 fichiers. Les mentions de preuves
sont contrôlées à nouveau et le manifeste réécrit après leur consignation.
