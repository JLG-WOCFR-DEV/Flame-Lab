# Mouvement des options et barre stable — R1 / R0a

Date : **13 octobre 2026**. Build courant **ace9/6334**, version **0.6.6-alpha.3**.
La reprise du mouvement a révélé un défaut de layout : à 1280 × 900, passer de
Play à Pause déplace les commandes sur une autre ligne et réduit le canvas
Équilibré de 879 × 782 à 879 × 779. La largeur du libellé provoque ce changement.
Le correctif réserve 3 rem aux libellés de transport ; styles, actions et
raccourcis existants sont conservés. Le delta runtime vérifié porte uniquement
sur `src/styles.css` ; aucun shader, solveur, format ou readback du moteur ajouté.

## Correction et vérification native

Le probe du build historique eb36/1597 observe les quatre états : pause/lecture,
injection on/off. Un diagnostic CSS distinct conserve 879 × 779 et une barre
haute de 91 pixels dans les quatre états. Ce diagnostic injecté n’est pas une
qualification du produit compilé.

Après compilation, le parcours natif vérifie **32 états**, Safe/Équilibré ×
840/960/1280/1600 pixels de largeur × quatre états de transport, fenêtre haute
de 900 pixels. Géométrie du canvas, de la barre et des deux commandes identique
pour chaque largeur/profil ; 32 captures reçues et décodées par le lecteur.
À 1280 × 900, le canvas courant mesure **879 × 779 dans les deux profils**.
Les autres tailles et positions réellement observées restent dans les reçus ;
cette tranche ne certifie pas toute l’interface responsive ni son accessibilité.

Le premier lecteur repère une erreur du collecteur : le sélecteur générique
`data-tone` désignait Play au lieu de l’injection. Le protocole et ses 32
captures sont conservés ; une seconde matrice avec le sélecteur spécifique
rejoue les contrôles et passe la relecture indépendante. Le correctif produit
ne change pas entre ces deux matrices.

## Cycles continus et prises en pause

Torche et Jet × Safe/Équilibré sont enregistrés chacun dans trois modes :
courant, lissage d’émission demandé, durée de vie limitée. Chaque cycle remet
la recette à zéro, conserve caméra/exposition/budgets fixes et vitesse simulée
1, puis coupe l’injection après six secondes simulées et observe dix secondes
supplémentaires. Aucune sauvegarde, prise PNG ni lecture volumique pendant le
cycle continu. Les repères et les observations CPU à 100 ms sont propres au
protocole QA ; l’horloge HUD reste publiée environ toutes les 500 ms.

La durée de vie est 1 s, sorties chaleur/suies/expansion et shredding nuls,
active box off ; optique opacity 0,9, brightness 4, linéaire/profondeur historique.
Les options de durée de vie sont transitoires. Le lissage est un contrôle de
scène 9 ; son cache interne n’est pas exposé par l’API. Les options sont testées
séparément. Arrêt d’injection ne signifie pas extinction physique.

Le lecteur reçoit **quatre vidéos / douze cycles**, **2 055 observations CPU**,
puis **72 PNG / 36 A/A exactes** sur des remises à zéro et phases en pause
séparées. À temps fixé dans chaque prise, l’option change les pixels et le retour
restaure exactement l’image dans les douze cas. Caméra avant/après et dimensions
sont identiques dans chaque cycle. Aucun payload GPU brut n’est conservé.

| Profil / recette | Mode | Temps réel QA (s) | Temps simulé sauvegardé (s) | Rapport simulé/réel |
| --- | --- | ---: | ---: | ---: |
| Safe / Torche | current | 16.15 | 16.12 | 0.999 |
| Safe / Torche | emission-linear | 16.13 | 16.11 | 0.999 |
| Safe / Torche | lifetime | 16.13 | 16.11 | 0.999 |
| Safe / Jet | current | 16.21 | 16.19 | 0.999 |
| Safe / Jet | emission-linear | 16.07 | 16.06 | 0.999 |
| Safe / Jet | lifetime | 16.09 | 16.07 | 0.999 |
| Équilibré / Torche | current | 16.69 | 16.56 | 0.992 |
| Équilibré / Torche | emission-linear | 16.78 | 16.56 | 0.987 |
| Équilibré / Torche | lifetime | 18.38 | 16.72 | 0.910 |
| Équilibré / Jet | current | 16.74 | 16.41 | 0.980 |
| Équilibré / Jet | emission-linear | 17.33 | 16.44 | 0.949 |
| Équilibré / Jet | lifetime | 19.86 | 16.23 | 0.817 |

Ces rapports concernent des sessions avec enregistrement vidéo et observations
QA. Ils rendent visible la progression plus lente de l’horloge, notamment sur
Jet/Équilibré avec durée de vie, sans mesurer un coût GPU isolé. Les coupures
et temps finaux effectivement observés restent dans les JSON ; les phases ne
sont pas appariées au sous-pas exact entre modes. La baseline générale et le
coût courant sans enregistrement restent ouverts. La mesure 60 fenêtres du
[build eb36/1597](./COUT_PLEIN_VIEWPORT_R0B_R1_R2_2026_10_13.md) est historique.

## Lecture des vidéos originales

L’index échantillonne les repères visuels toutes les 0,16 s et conserve leurs
PTS et intervalles d’incertitude. **1 970 frames échantillonnées**, douze
segments, sources WebM inchangées : aucune accélération ni réencodage. Les
96 PNG dérivés servent à une revue temporelle clairsemée. Le lecteur indépendant
`tmp_ed4b18b0`, exit 0, vérifie sources, repères, empreintes et décodage des PNG.
Le lecteur intégré a chargé le Jet/Safe sans erreur, en 1280 × 900 à cadence 1× ;
ce constat ne constitue pas une approbation de la fluidité continue.

- [Jet Safe — current, lecture originale](http://127.0.0.1:5199/artifacts/native-option-motion-2026-10-13/campaign-r2/safe-animated-jet/native-observation.webm#t=8.08,24.08).
- [Jet Safe — emission-linear, lecture originale](http://127.0.0.1:5199/artifacts/native-option-motion-2026-10-13/campaign-r2/safe-animated-jet/native-observation.webm#t=30.8,46.76).
- [Jet Safe — lifetime, lecture originale](http://127.0.0.1:5199/artifacts/native-option-motion-2026-10-13/campaign-r2/safe-animated-jet/native-observation.webm#t=53.32,69.32).

Les prises natives à champs figés du Jet Safe montrent un grain et des bandes
encore visibles. Le lissage les atténue sans produire les langues fines visées ;
le cœur reste large. L’optique de durée de vie ajoute une enveloppe sombre et
une teinte plus rouge. **Look non approuvé, défaut conservé**. Ces constats
portent sur les prises et témoins relus ; ils ne remplacent pas une revue
complète du mouvement à 1×. La prochaine expérience isole le budget de marche
du rayon, à champs et exposition fixes, avant de changer la simulation.

![Témoins temporels](../artifacts/native-option-motion-2026-10-13/video-review-r2/temporal-samples.png)

## Protocoles et incidents conservés

- Validation préalable `tmp_da85f6f8`, exit 0.
- Premier pilote `tmp_fa3e0b49`, exit 1 après le premier cycle : commande de
  réenregistrement bookmark incorrecte ; la commande Maj de l’interface est
  ensuite utilisée. Vidéo et protocole original conservés.
- Première matrice `tmp_d92a0b7e`, exit 1 : les six cycles Safe sont reçus sur
  eb36/1597, puis la variation de géométrie Équilibré empêche le premier cycle.
- Probes layout `tmp_129307c8` et `tmp_c0f6f6e7`, exit 0 ; probe Safe tenté après
  changement de CSS `tmp_f030f9a0`, exit 1, arrêté par la provenance avant
  ouverture du navigateur. Aucun résultat Safe de ce probe revendiqué.
- Validation/typecheck/build/provenance `tmp_d69a7595`, exit 0.
- Première matrice layout `tmp_9cd8daa8`, exit 0 ; lecteur `tmp_17b06683`, exit 1,
  erreur de sélecteur de l’injection identifiée.
- Matrice corrigée et deux lecteurs `tmp_710dda4d`, exit 0.
- Douze cycles courants `tmp_2d72e187`, exit 0.
- Premier index FFmpeg `tmp_af0f0722`, exit 1 : muxer rawvideo indisponible dans
  le binaire fourni. Protocole et message conservés. Index navigateur et PNG
  `tmp_5c5aa87d`, exit 0 ; aucun format de vidéo changé.

## Identités et suite

Build `ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d` ; sources
`633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f` ; sorties
`e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1`.

[Runner de mouvement](../scripts/run-native-option-motion.mjs),
[lecteur des cycles](../scripts/review-native-option-motion.mjs),
[runner layout](../scripts/run-native-transport-layout.mjs),
[lecteur layout](../scripts/review-native-transport-layout.mjs).

Les reçus passent dans leur portée. Le verdict de look et de fluidité visuelle
continue reste ouvert ; des extraits clairsemés ne prouvent pas une lecture
complète à vitesse normale. Les vidéos originales peuvent être relues à 1×.
Options toujours off par défaut ; prochaines hypothèses de détail fondées sur
les prises figées et leurs témoins temporels. Matrices du défaut, exports/SDK
courants et Windows restent à qualifier. Aucun lot R0–R7 clôt globalement.
