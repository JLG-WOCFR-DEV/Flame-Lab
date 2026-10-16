# Liquides 2D — premières mesures navigateur

Date : 25 septembre 2026. Ces résultats portent surtout sur le candidat
**froid**, dans l'application commune 2D/3D. Un cas de repos froid 64 × 48
atteint désormais 60 secondes simulées ; une chauffe réactive courte montre
une consommation de carburant, sans certifier le modèle thermique, l'extinction,
l'hydrostatique ni une performance générale.
Le document logique courant est en **version 2**, avec `thermalMode: cold` par
défaut et migration des scènes v1 vers ce mode. Le choix « Chaleur et
combustion » est expérimental : un essai GPU court compile et verse de l'eau
à température ambiante ; une reprise de chauffe avec carburant passe ensuite
ses contrôles numériques ciblés, mais garde des températures de trace extrêmes.
Ni la réaction stable ni l'extinction ne sont certifiées.
Les campagnes portent sur **plusieurs états de source successifs** ; aucun
verdict global ne vaut encore pour la source finale en cours de correction.

## Campagne reproductible initiale

Script : `scripts/liquids/run-liquid-browser-campaign.mjs`. Serveur Portly
existant à `http://127.0.0.1:5199/`, Chrome `153.0.8010.54`, session neuve par
résolution. Le script attend que Volume3D soit prêt avant de changer de mode,
car ce changement conserve sa scène. Aucune boucle rAF n'est remplacée.

Trois lectures GPU explicites : bac vide, après versement, après pause.
Commande eau : 0,5 L/s, centre (1 m, 1,2 m), rayon 0,05 m, tenue pendant
60 callbacks rAF natifs. Le nombre de pas et le temps physique sont lus sur
le GPU ; ils diffèrent entre les résolutions. Ces essais ne constituent donc
pas une comparaison de convergence à temps physique identique.

| Mesure | 128 × 96 | 64 × 48 |
|---|---:|---:|
| Verdict de la courte campagne | Réussie | Réussie |
| Pas intégrés | 230 | 124 |
| Temps simulé au bilan | 0,60954 s | 0,67481 s |
| Eau admise | 292,26835 mL | 324,90623 mL |
| Résidu volumique eau | 1,8873e-10 m³ | 5,8511e-11 m³ |
| Liquide dans les solides | 0 | 0 |
| Maximum `abs(dt div)` au dernier pas | 3,1429e-7 | 1,7376e-7 |
| Itérations pression au dernier pas | 400 | 191 |
| Intervalle rAF médian | 110,0 ms | 16,7 ms |
| Intervalle rAF p95 | 115,3 ms | 18,7 ms |
| Mémoire des buffers du solveur | 2 136 704 octets | 540 544 octets |

Les deux essais utilisent 256 invocations dans le workgroup de pression,
contre 64 dans les autres passes. Les limites du device obtenu autorisent
256 invocations ; les limites supérieures de l'adaptateur n'ont pas été
supposées disponibles. Ces mesures sont des intervalles de présentation rAF,
sans requêtes de timestamps GPU. Une seule répétition a été réalisée ici.
La résolution 128 × 96 reste trop lente pour une interaction fluide dans cet
essai. L'arrêt automatique et les seuils de validité n'ont pas été désactivés.

Seuils vérifiés : fractions à 1e-6, absence de liquide solide à 1e-6,
résidu de masse inférieur à `max(1e-10 m³, 1e-4 × volume introduit)`,
`abs(dt div) <= 1e-5`, CFL <= 0,45 à la tolérance d'arrondi, absence d'arrêt
numérique et pause sans progression ni injection différée. La comparaison
débit/temps global reste un diagnostic heuristique, puisque ce temps inclut
des transitions sans commande ; elle n'est pas une preuve de dosage exacte.

## Provenance et artefacts

- Portly 128 × 96 : `tmp_8e6580e8` ; rapport et image dans
  `artifacts/liquids/browser-128-pcg256-ready/`.
- Portly 64 × 48 : `tmp_039fbe64` ; rapport et image dans
  `artifacts/liquids/browser-64-pcg256-ready/`.
- SHA-256 combiné des sources runtime suivies par le script, identique au
  début et à la fin des deux essais :
  `8010ded9d2150b4b6643892e62469172eecaf70d7734d98f035814509208c2c0`.
- SHA-256 du script :
  `6b4fadd3f4752d803673e0ea92c23fe9b8bc5d6f5f0fa28a379c10a318937aad`.

Les JSON détaillent les fichiers hachés. Cette empreinte partielle n'est pas
une attestation du bundle complet. Toute modification ultérieure du runtime
demande une nouvelle mesure ; la pression réutilisant le pas précédent et le
port thermique ne sont pas couverts par cette première baseline.

L'échec de préparation `tmp_b9015c39` est conservé séparément : le script
initial demandait Planar2D avant que la capture de scène Volume3D soit prête.
Il n'avait pas atteint le solveur liquide et ne produit aucun verdict physique.

## Campagnes froides après warm-start PCG

Trois exécutions supplémentaires du même script ont réussi dans Chrome réel
`153.0.8010.54`, avec lectures GPU aux seuls checkpoints bac vide, après
versement et pause. Elles ont chacune un JSON et une capture ; les trois
rapports portent `ok: true`, sans check échoué, exception de page ni erreur
console WebGPU détectée. Les commandes sont à **0,5 L/s par matière**, rayon
0,05 m. La durée est exprimée en callbacks rAF natifs et le temps physique
intégré est relevé au bilan : les essais n'ont pas une durée simulée commune.

| Mesure au bilan après pause | 128 × 96 eau, 60 rAF | 64 × 48 eau, 60 rAF | 64 × 48 eau + carburant, 120 rAF |
|---|---:|---:|---:|
| Checks réussis | 72/72 | 72/72 | 74/74 |
| Pas intégrés au total | 224 | 123 | 246 |
| Temps simulé | 0,613823 s | 0,671442 s | 1,209593 s |
| Eau admise | 281,910761 mL | 323,220098 mL | 583,962305 mL |
| Carburant admis | — | — | 583,962305 mL |
| Résidu volumique eau | −4,0489e-12 m³ | −2,2463e-11 m³ | −8,3677e-11 m³ |
| Résidu volumique carburant | — | — | −7,7548e-11 m³ |
| `maxCfl` au dernier pas | 0,343838 | 0,402988 | 0,367965 |
| `maxDivergenceDt` au dernier pas | 1,6172e-7 | 1,9938e-7 | 1,7781e-7 |
| Itérations pression au dernier pas | 238 | 132 | 205 |
| Liquide dans les solides | 0 | 0 | 0 |
| Intervalle rAF médian / p95 | 75,4 / 82,9 ms | 16,7 / 18,3 ms | 16,7 / 18,2 ms |
| Buffers solveur alloués | 2 186 368 octets | 553 088 octets | 553 088 octets |

La troisième exécution vérifie aussi la disponibilité après les transitions
**Liquides → Volume3D → Flamme Planar2D → Liquides** ; les trois états de
retour attendus figurent dans `runtimeSwitches`. Eau et carburant ont chacun
été admis, et les fractions combinées sont restées sous 1 + 1e-6 dans les
checkpoints. La pause conserve pas, temps, dose et champs engagés. Ces
résultats montrent ce parcours froid court ; ils ne démontrent ni repos
hydrostatique, ni comportement thermique, ni extinction.

Rapports et captures :

- [128 × 96, eau — rapport](../artifacts/liquids/browser-128-warm-start/report.json) ·
  [capture](../artifacts/liquids/browser-128-warm-start/liquid-water.png) ;
- [64 × 48, eau — rapport](../artifacts/liquids/browser-64-warm-start/report.json) ·
  [capture](../artifacts/liquids/browser-64-warm-start/liquid-water.png) ;
- [64 × 48, deux matières et transitions — rapport](../artifacts/liquids/browser-64-both-switches/report.json) ·
  [capture](../artifacts/liquids/browser-64-both-switches/liquid-both.png).

Les trois rapports ont la même empreinte combinée des sources suivies, au
début et à la fin de chaque mesure :
`3f068f23947458f813979202c8e4fc620badc988fcbc0789fa69226a62b6393f`.
L'empreinte du script est
`0dee06a789a477e756e4fbeff812f91889f3aee279d3659eb3421a36eb185c69`.
Ces SHA identifient le code de ces campagnes, **antérieur à l'intégration
thermique et au schéma de scène v2** ; ils ne certifient pas le runtime actuel.
Les intervalles rAF sont des mesures de présentation sur un seul passage,
sans timestamp GPU. Le parcours 128 × 96 demeure sensiblement plus lent dans
cette observation ; aucune cadence cible ni accélération causale du warm-start
n'en est déduite.

## Contrôles récents d'interaction et de compilation thermique

- [Campagne d'interactions 64 × 48](../artifacts/liquids/browser-64-interactions/report.json) :
  `ok: true`, **76/76 checks**, Chrome headless `153.0.8010.54`. Les
  checkpoints confirment pause sans dose clavier/pointeur, un seul pas via
  « Pas », déplacement visible de la cible clavier, bornes du rayon,
  arrêt des doses après perte de focus et `pointercancel`, import logique
  valide, rejet d'un import corrompu sans mutation, et reset vers le stock
  initial. Les captures de la cible, de l'import et du reset sont dans le
  [dossier d'artefacts](../artifacts/liquids/browser-64-interactions/).
- [Smoke thermique 64 × 48](../artifacts/liquids/browser-64-thermal-headless/report.json) :
  `ok: true`, **82/82 checks**, Chrome headless `153.0.8010.54`. Le mode
  `reactive-v1` compile, intègre 27 pas jusqu'à **0,222943 s** avec un
  versement d'eau à **293,15 K**, conserve les inventaires finis et reste
  stable en pause. Le bilan indique `burnedFuel = 0`, évaporation nulle et
  `igniterEnergy = 0` : cet essai ne met en jeu ni carburant, ni allumeur,
  ni combustion. Sa [capture](../artifacts/liquids/browser-64-thermal-headless/liquid-water.png)
  montre seulement ce parcours ambiant.

Ces deux rapports enregistrent chacun une empreinte des sources identique au
début et à la fin : `46f128481128d6763415a001f8dfcf7f54e73ad44f4fa3452e86b1bb9400506d`
pour l'interaction et `ffc87c35b6738ad98c41d8f6a13db1f8f416161679c42a95739b6a1f2de346b6`
pour le smoke thermique. Ils ne certifient pas les modifications du solveur
postérieures à ces mesures.

## Repos prolongé : premier NO-GO, puis reprise froide 64 × 48 réussie

La [campagne de repos froid 64 × 48 visant 60 s simulées](../artifacts/liquids/browser-64-rest-60s/report.json)
échoue (`ok: false`) au premier checkpoint, après **25 pas et 0,208333 s**.
Le diagnostic donne `flag = 35`, `halt = true` et un dépassement maximal de
fraction de `1,0728836 × 10⁻⁶`, au-delà de la borne `10⁻⁶`. Le résidu de masse
d'eau à ce checkpoint est `−1,8742313 × 10⁻⁹ m³` ; la vitesse parasite maximale
observée est `5,0846525 × 10⁻⁶ m/s`, sans en tirer de conclusion
hydrostatique. **Cet essai n'avait pas atteint 60 s.** Les succès des courts
versements ci-dessus restent des observations distinctes.
Le rapport `tmp_fbce7eef` consigne une empreinte runtime identique au début et
à la fin : `19b3b10e9ff5093924a539b1555443851ede57700630f58663a512f746e2066c`.

Après correction du flux final, la [reprise sur le même bac froid 64 × 48](../artifacts/liquids/browser-64-rest-flux-repair/report.json)
réussit `ok: true`, **425/425 contrôles**, en Chrome headless `153.0.8010.54`.
Elle intègre **7 207 pas et 60,063923 s** sur la fixture d'eau initiale
`cold-water-rest.json`, avec `flag = 0`, sans arrêt, sans liquide dans les
solides et avec fractions bornées à `1 + 10⁻⁶` aux checkpoints. Le stock
initial est de **14,84375 L** ; la dérive finale du volume présent est de
**−0,264862 mL** (`−2,6486224 × 10⁻⁷ m³`, environ −0,00178 %). Le résidu
de bilan final est `−2,6467598 × 10⁻⁷ m³`. La tolérance de masse de cette
campagne est `max(10⁻¹⁰ m³, 0,1 % du stock initial)` ; elle est respectée
dans ce cas. Les vitesses de face maximales observées atteignent
**0,008492 m/s** ; le rapport les consigne sans seuil de preuve hydrostatique.
La source runtime SHA-256 est identique avant et après :
`447ece2201b8071fc6a8af53256db0b1bab391f6d6d4c3d76964e067c3bb87a1`.
Cette campagne couvre le repos de ce bac froid à cette grille, pas les
versements prolongés, les autres grilles, la chauffe ou la flamme.

Le [smoke 64 × 48 des forces thermiques passives](../artifacts/liquids/browser-64-thermal-force-passive/report.json)
réussit **82/82 checks** en mode `reactive-v1` avec eau ambiante : 27 pas,
0,221626 s simulée, `flag = 0`, sans carburant brûlé, évaporation ou énergie
d'allumeur. Il atteste ce parcours de compilation et de force passive
seulement ; aucune réaction, extinction ou stabilité longue n'en découle.
Le rapport `tmp_4235c676` consigne une empreinte runtime identique au début et
à la fin : `02eed3108745a53728a033d145eaacd8f6ef4f0177eae7bafdebe57f93bee449`.

## Première chauffe réactive : NO-GO reproductible

La [première campagne de chauffe 64 × 48](../artifacts/liquids/browser-64-thermal-heating-first/report.json)
(`tmp_271d255e`) et son [replay instrumenté](../artifacts/liquids/browser-64-thermal-heating-diagnostic/report.json)
(`tmp_04bb2fba`) échouent tous deux après **210 pas validés et 1,550766 s**
simulée, avec `flag = 1027` et `halt = true`. La fixture est
`finite-fuel-5ml.json` ; l'allumeur de **5 000 W** est maintenu pendant
120 callbacks rAF. Les deux rapports, leurs snapshots bruts, captures et
archives `source-before/` restent dans leurs dossiers respectifs :
[snapshot initial](../artifacts/liquids/browser-64-thermal-heating-first/heated.json),
[snapshot instrumenté](../artifacts/liquids/browser-64-thermal-heating-diagnostic/heated.json),
[sources initiales](../artifacts/liquids/browser-64-thermal-heating-first/source-before/)
et [sources du replay](../artifacts/liquids/browser-64-thermal-heating-diagnostic/source-before/).

L'instrumentation du replay situe le premier refus rapporté à la **validation
thermique finale** (`failureStage = 5`) : `failureReason = 203` signifie que
le canal d'oxygène gazeux `GO` est négatif dans la cellule **352**, avec
`failureValue = −7,105427 × 10⁻¹⁵ kg` pour une limite de zéro. Ce très petit
dépassement suffit au rejet selon le critère actuel. Le champ commis relu
après l'arrêt est celui du pas précédent ; il ne contient pas le candidat
refusé. Le premier déclarant concurrent n'est pas garanti être la cellule
d'indice minimal. Les deux snapshots chauffés ont la même empreinte de champs
commis ; le replay ajoute les métadonnées de refus sans modifier les seuils
ni les opérateurs. Voir la [revue indépendante du défaut thermique](../scripts/liquids/reference/THERMAL_FAILURE_REVIEW.md).

Cette revue constate séparément une trace de carburant à **47 650 K** dans
une cellule presque vide et un maximum thermique historique de **57 555 K**.
Elle démontre des limites possibles de fermeture locale à haute température,
sans établir qu'elles ont causé le refus `GO` de la cellule 352. La chauffe
réactive de ces deux campagnes reste **NO-GO** ; elles ne qualifient ni combustion stable,
ni extinction, ni réallumage. Le succès du repos froid et les smokes à eau
ambiante conservent leur portée propre.

## Reprise après correction d'enthalpie : 171 contrôles réussis, température non qualifiée

La [reprise thermique 64 × 48](../artifacts/liquids/browser-64-thermal-enthalpy-repair/report.json)
(`tmp_510b8050`) utilise la même fixture de **5 mL de carburant** et un
allumeur à **5 000 W**. Elle réussit **171/171 contrôles** de budgets numériques,
chauffe délivrée et pause : `flag = 0`, `halt = false`, **486 pas** et
**2,794386 s** simulées au bilan final. Après la pause, temps, pas et champs
restent inchangés. Le résidu final de masse thermique est
`−3,11957 × 10⁻¹⁰ kg` et celui d'énergie `0,001902 J` ; le rapport donne les
tolérances appliquées. Les empreintes de chaque source au début et à la fin
sont identiques, et les [snapshots bruts](../artifacts/liquids/browser-64-thermal-enthalpy-repair/heated.json)
restent disponibles avec le rapport.

La consommation cumulée observée atteint **196,4 mg** de carburant, dont
**116,1 mg pendant les 1,076 s qui suivent l'arrêt de l'allumeur**. Le script
enregistre cette poursuite ; ses options `requireCombustion`,
`requireExtinction` et `requireReignition` sont désactivées. Cette campagne
n'est donc pas une certification de combustion stable, d'extinction ou de
réallumage. Dans le snapshot chauffé, une trace de carburant presque vide
atteint encore **45 980 K** ; le maximum thermique historique enregistré
atteint **62 311 K** à la fin. Ce défaut de température locale reste ouvert,
avec une correction du transport d'énergie en cours. Le NO-GO initial à
210 pas ci-dessus reste archivé et ne se substitue pas à ce nouveau résultat.

## Chauffe corrigée et comparaison eau/témoin : portée par état de source

Une [reprise de chauffe après correction du stockage thermique spécifique](../artifacts/liquids/browser-64-thermal-ftz-guard/report.json)
(`tmp_701518e1`) réussit **171/171 contrôles**, avec un maximum thermique
historique d'environ **2 056 K**. Ce résultat remplace l'observation extrême
de la campagne d'enthalpie pour **cette source**, sans effacer les rapports
antérieurs ni prouver à lui seul l'extinction.

Sur ce même état de source, la [campagne avec eau](../artifacts/liquids/browser-64-water-suppression-first/report.json)
(`tmp_63029419`) réussit **289/289 contrôles** et le [témoin sans eau](../artifacts/liquids/browser-64-water-free-control/report.json)
(`tmp_0baf1e9a`) **288/288**. Leur [comparaison explicite](../artifacts/liquids/water-control-first-comparison.json)
(`tmp_a0ea3786`) réussit **17/17 contrôles**, y compris mêmes champs et même
horloge simulée avant l'intervention. Dans la fenêtre observée après ajout
d'eau, la combustion du **modèle réduit** tombe sous la borne de taux mesurée,
alors que le témoin continue à consommer du carburant ; **78,67 % du stock
liquide initial** reste dans le cas avec eau. Il s'agit d'une extinction
observée **dans ce modèle et pour cette paire**, pas d'une validation de
physique de feu calibrée. Les durées simulées divergent après l'intervention ;
ce n'est pas une étude de convergence à temps égal.

Un échange thermique borné a ensuite été ajouté. La [campagne finale avec eau](../artifacts/liquids/browser-64-water-suppression-final/report.json)
(`tmp_8dbe907e`) réussit individuellement **289/289 contrôles** ; le
[témoin final sans eau](../artifacts/liquids/browser-64-water-free-control-final/report.json)
(`tmp_5d2618eb`) réussit **288/288**. En revanche, la
[comparaison finale](../artifacts/liquids/water-control-final-comparison.json)
(`tmp_d380d27c`) est **NO-GO** : **8/9 contrôles** seulement, car les champs
et l'horloge simulée avant intervention ne sont pas identiques. Les budgets
en callbacks rAF natifs ne garantissent pas une même trajectoire simulée.
Ces deux résultats individuels ne constituent donc **pas une paire causale
exactement appariée** ; la preuve précédente reste spécifique à sa source.

Le [dernier essai d'interactions 64 × 48](../artifacts/liquids/browser-64-interactions-final/report.json)
(`tmp_f3754a5c`) échoue avant le reset : **75/76 contrôles**, arrêt numérique
`flag = 131`, `halt = true`, `CFL = 0,453019` au-dessus de la borne `0,45`.
Cet échec précède la correction du pas décrite ci-dessous. Build, `validate:project` et typecheck ont
réussi via Portly `tmp_3ebf0179`, ce qui ne remplace pas cette campagne GPU.
La source finale reste en cours de qualification ; aucun état global validé
n'est annoncé.

## Vérifications encore nécessaires

Stabilité longue dans les autres scénarios, débordement et sorties, repos
hydrostatique quantifié, comparaison à deux pas de temps, transitions
répétées, thermique couplée GPU avec carburant
et allumeur, extinction et réallumage.
La campagne courte eau + carburant et une séquence de transitions ont été
observées ; la campagne d'interactions et le smoke thermique ambiant ont
aussi réussi. Le premier essai de repos long reste archivé comme **NO-GO** ;
la reprise corrigée réussit pour son bac froid 64 × 48. Ces parcours ne
remplacent pas les autres validations étendues. Le NO-GO thermique à 210 pas
et les traces chaudes de la reprise d'enthalpie restent historiques ; une
source ultérieure ramène le maximum à environ 2 056 K. La paire eau/témoin
de cette source montre l'extinction du modèle, tandis que la comparaison de
la paire finale échoue ; le replay d’interactions après correction CFL réussit. Les corrections
et une qualification globale de la source finale restent nécessaires.
La campagne Windows/NVIDIA 3D reste indépendante.

## Point de pause — 25 septembre 2026

Pause demandée par l’utilisateur après la vérification du pas de temps. Le
[replay d’interactions](../artifacts/liquids/browser-64-interactions-cfl-margin/report.json)
(`tmp_e40934dd`) réussit **97/97 contrôles**, sous Chrome 153 et rAF natif,
avec sources inchangées. Il couvre notamment la perte de focus, le reset,
l’import et le chargement explicite du bac de **5 mL** en pause. Aucune
exception navigateur ni erreur WebGPU/shader n’est relevée.

La cible prédictive CFL vaut désormais `0,42` ; le refus final reste à `0,45`.
Cette marge est empirique et ne garantit pas toutes les projections.
`validate:project` après correction réussit (`tmp_99f18f7a`). Le dernier
build/typecheck complet (`tmp_3ebf0179`) précède cette modification CFL.

La qualification thermique sur cette dernière révision, le repos 128, le
réallumage et l’épuisement complet du carburant restent à faire. Les résultats
eau/témoin précédents conservent leur portée et leurs limites ci-dessus.
Aucun paquet livré ; `MANIFEST.sha256` reste à régénérer avant livraison.
Le serveur de développement reste disponible.

## Reprise avec Grok — pilotage explicite apparié

Le correctif proposé par Grok Expert a été revu et intégré dans l’API de test
et les campagnes. `step(commands?)` copie et valide les commandes pour un
seul sous-pas ; `step()` garde son comportement sans commande. La promesse
confirme la soumission GPU ; l’acceptation numérique est vérifiée aux
checkpoints. Aucune lecture GPU par sous-pas, aucun shader ou seuil changé.

Le mode `--explicit-substeps` exige les cinq budgets `--heat-steps`,
`--off-steps`, `--water-steps`, `--quench-steps`, `--relight-steps`. Les options
`--*-frames` restent réservées au parcours rAF normal ; les mélanges sont
refusés. Les phases explicites vérifient le nombre réel de pas commités.

Résultats locaux sur la source intégrée :

- Référence `validate:project` avant modification : PASS `tmp_6926d3b3`.
- Typecheck et syntaxe des scripts : PASS `tmp_5c5e24ca`.
- [Interactions](../artifacts/liquids/browser-64-grok-explicit-interactions/report.json) :
  **126/126**, `tmp_5394b448`, dont concurrence, annulation, capacité, invalidité,
  copie des commandes, reset et absence de dose persistante.
- [Eau](../artifacts/liquids/browser-64-grok-explicit-water/report.json) :
  **294/294**, `tmp_06666acb`, avec gates combustion et extinction demandées.
- [Témoin](../artifacts/liquids/browser-64-grok-explicit-control/report.json) :
  PASS `tmp_52bd6ae8`, même séquence explicite sans dose d’eau.
- [Comparaison exacte](../artifacts/liquids/grok-explicit-comparison.json) :
  **18/18**, `tmp_4ddb41c5` (premier passage `tmp_35c4462e`). Même horloge,
  champs et bilans avant intervention à **3,086022 s**. L’eau garde **71,76 %**
  du stock liquide initial et aucune augmentation résolue du compteur de
  combustion sur **5,1821 s** ; le témoin consomme **308,89 mg** sur sa fenêtre
  de **3,4553 s**. Les fenêtres se recouvrent sur **3,0363 s**.
- La paire ancienne non appariée reste refusée pour différence des champs et
  de l’horloge (`tmp_4ddb41c5`) ; aucun assouplissement du comparateur.
- [Parcours rAF par défaut](../artifacts/liquids/browser-64-grok-default-raf/report.json) :
  PASS `tmp_5823fae2`, gate combustion active.

Ces observations concernent le modèle réduit, avec durées simulées différentes
après intervention. Ni convergence à temps égal, ni physique de feu calibrée,
ni bit-identité inter-GPU ne sont établies. La suite visuelle Fire-X est
décrite dans la roadmap ; le rendu n’a pas changé dans cette tranche.
# Rendu visuel — campagne du 26 septembre 2026

Le [rendu Visuel/Diagnostic](./LIQUID_VISUAL_RENDERING.md) ajoute uniquement
des passes d’affichage. Les preuves suivantes concernent Chrome WebGPU et la
fixture 5 mL, 64 × 48, pilotée par 240/360/360/720/0 sous-pas explicites.

- [Eau](../artifacts/liquids/visual-2026-09-26/water-fixed/report.json),
  `tmp_dcebe28f` : **335/335**, aucune erreur shader/device.
- [Témoin sans eau](../artifacts/liquids/visual-2026-09-26/control-fixed/report.json)
  et [comparaison](../artifacts/liquids/visual-2026-09-26/comparison-fixed.json),
  `tmp_608a38b6` : **334/334**, puis **18/18**.
- Au checkpoint `heated`, les captures Visuel/Diagnostic diffèrent ; les
  champs engagés (fractions, vitesses et huit champs thermiques), le temps,
  les sous-pas et les bilans restent exactement identiques après chaque
  changement de mode. Captures :
  [Visuel](../artifacts/liquids/visual-2026-09-26/water-fixed/display-visual.png),
  [Diagnostic](../artifacts/liquids/visual-2026-09-26/water-fixed/display-diagnostic.png).
- [Interactions](../artifacts/liquids/visual-2026-09-26/interactions/report.json),
  même job : **126/126** (pause, pas explicites, commandes, reset/import).
- État avant eau exactement apparié à 3,086022 s ; fenêtre eau sans combustion
  résolue pendant 5,182072 s, avec 71,7595 % de carburant liquide initial
  restant. Le témoin consomme 308,894 mg en 3,455272 s. Les durées après eau
  divergent : aucune revendication de convergence à temps égal.

Deux essais intermédiaires sont conservés : `water/report.json` échoue à
l’initialisation sur le mot réservé WGSL `meta`, corrigé en `displayCounters` ;
`comparison.json` refuse la paire car un mauvais argument de lancement du
témoin avait refait une campagne avec eau. La reprise emploie explicitement
`--control-water-phase`, sans relâcher le comparateur.

Inspection des PNG : contours plus continus et halo discret ; la forme reste
une flamme étroite sur une grille 64 × 48. Aucun coût GPU propre au nouveau
rendu, ni performance 128, ni parité visuelle Fire-X n’est certifié. Pas de
nouvelle preuve de réallumage, épuisement ou simulation de suie/condensation.

## Contrôles de clôture du rendu (26 septembre)

`validate:project` avant modification : PASS (`tmp_0687bebe`). Après modification : `validate:project`, `typecheck` et `build` PASS (`tmp_a8771af2`), avertissement de chunks > 500 kB conservé. `git diff --check` passe. Aucun paquet publié ; `MANIFEST.sha256` devra être régénéré avant un paquet livrable. [Planche et légendes préparées avec Grok](../artifacts/liquids/visual-2026-09-26/COMPARAISON.md).
