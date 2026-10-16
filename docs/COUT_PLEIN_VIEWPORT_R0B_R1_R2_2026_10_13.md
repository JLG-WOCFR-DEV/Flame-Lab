# Coût natif à viewport constant — R0b / R1 / R2

Preuve attachée au build historique **eb36/1597** ; le [correctif de barre courant ace9/6334](./MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md) change le CSS et impose ses qualifications propres.

Date : **13 octobre 2026**. Intention : mesurer les intervalles de l’application
complète à la taille des captures, sans que l’ouverture du profiler réduise le
canvas. Le runtime reste **eb36/1597**, version **0.6.6-alpha.3** ; cette tranche
ajoute des protocoles QA et des preuves, sans modification du moteur.

## Protocole figé

- Build `eb368a0fff65c2ef02ad5f288b952ec1c849baadd448c806241509abd02c9569`.
- Sources `15977361b8175ed883bd9abe226d0d4656bbe84ac284cd922d7fdeb5ff82adb7`.
- Sorties `310adae25b5a95ccf626c13e7def1d2bfd1109fded37d0e0178478afc915a8c7`.
- Electron compilé, profil utilisateur temporaire propre pour chacun des
  quatre couples Torche/Jet × Safe/Équilibré ; renderer attesté et GPU matériel.
- Fenêtre 1280 × 900, DPR 1, buffer du canvas **879 × 782 en Safe**, **879 × 779 en Équilibré**. La taille CSS
  arrondie relevée est 879 × 783 en Safe et 879 × 779 en Équilibré ; les pixels
  du buffer sont comparés séparément, à dimensions fixes dans chaque profil. Le panneau profiler reste fermé.
- L’enregistreur existant est monté dans le panneau fermé. Le protocole appelle
  ses boutons DOM existants Démarrer/Nouvelle/Arrêter. Il ne change ni CSS ni
  API runtime. L’overhead de cet enregistreur fait partie de la mesure ; ce
  protocole ne qualifie pas un parcours clavier de lancement de mesure.
- Trois répétitions par couple, cinq fenêtres de dix secondes par répétition.
  Ordre pair : courant → lissage → courant → durée de vie → courant ; ordre
  impair : courant → durée de vie → courant → lissage → courant. Chaque option
  est ainsi encadrée par deux références proches.
- Chaque fenêtre repart d’un reset froid de la même recette, avec au moins
  trois secondes simulées de chauffe. Pas de rayon, résolution de rendu,
  pression, filtres, bloom et sharpen restent ceux du profil. Vitesse simulée 1,
  qualité fixe, adaptation et filtre temporel désactivés.
- Les trois branches sont compilées avant les fenêtres dans le même moteur.
  Les allocations déjà chaudes restent présentes dans tous les modes ; il ne
  s’agit pas d’une mesure de mémoire à froid.
- Courant : modèles/optique expérimentaux off, lissage off. Lissage : contrôle
  `emissionReconstruction` true, modèles/optique off. Durée de vie : modèle
  actif, durée 1 s, sorties chaleur/suies/expansion et shredding nuls ; optique
  active, opacity 0,9, brightness 4, reconstruction linéaire, profondeur
  historique ; lissage d’émission off. Aucune combinaison des deux options.
- Le contrôle demandé de lissage est relu dans les documents natifs. L’API ne
  publie pas le statut interne de son cache ; aucune observation de ce statut
  n’est revendiquée. Le statut actif de l’optique est disponible et vérifié.
- Les sauvegardes et observations d’état sont effectuées avant Démarrer et
  après Arrêter. Aucun PNG, vidéo ni readback volumique pendant les fenêtres.
  Deux observateurs DOM bornés vérifient dimensions et fermeture du panneau.

Le pilote reçu (`tmp_fed2a993`, exit 0) conserve exactement cette géométrie
avant/après, avec **150 intervalles rAF**. Le premier pilote échoue uniquement
sur une attente CSS de 782 au lieu de 783 ; ses fichiers restent conservés.
La correction du protocole compare les vrais pixels, sans changer le runtime.

La première campagne (`tmp_7adadead`, exit 1) reçoit les trente fenêtres Safe,
puis s’arrête avant toute mesure Équilibré : le protocole attendait à tort sa
hauteur à 782 au lieu des 779 pixels effectivement observés. Les deux cas Safe
ont chacun leur attestation finale et sont conservés. Le protocole original est
figé par SHA-256 dans `operations/protocol-full-r1.mjs`. La reprise ne rejoue que
les deux cas Équilibré non mesurés. Le lecteur vérifie explicitement l’échec,
l’absence de fenêtres dans son cas rejeté et les deux versions de protocole.
Aucun résultat de performance n’a motivé la reprise ; aucun seuil n’a changé.

## Lecture et portée

Le lecteur indépendant vérifie les reçus individuels et le rapport, les
empreintes, les contrôles demandés/effectifs, les observations de dimensions et
les intervalles exacts complets sans overflow ni perte de samples. Il recalcule
moyenne, p50, p95, p99 et ratios contre les deux références voisines. Réception
valide et seuil de performance sont deux verdicts séparés : un ralentissement
n’est pas transformé en échec de réception ni effacé par une nouvelle tentative.

Les seuils Safe existants restent **FPS p50 ≥ 55 et intervalle p95 ≤ 20 ms**,
appliqués fenêtre par fenêtre. Équilibré reste mesuré sans SLA.

La machine est partagée avec d’autres travaux. Les inventaires Portly avant et
après chaque couple documentent les processus qu’il connaît ; ils ne couvrent
pas tout le système et ne prouvent pas une exclusivité GPU. Ces observations
peuvent guider une décision, mais n’établissent pas un surcoût causal isolé.
Les intervalles rAF ne mesurent ni présentation physique à l’écran ni temps
actif d’un kernel GPU. Des intervalles proches de 60 Hz ne prouvent pas un coût
nul : ce plafond peut masquer une partie du surcoût. Les champs évoluent entre fenêtres ; leur couverture
visuelle n’est pas identique. Le taux simulé utilise des samples HUD espacés
d’environ 500 ms et inclut l’incertitude des observations aux extrémités.

Cette tranche ne certifie pas les huit scénarios du défaut, les cinq profils
runtime complets, les autres recettes, les exports/SDK courants, Windows ou une
comparaison appariée avec Fire Pro. Aucun défaut n’est promu. Le mouvement à
vitesse normale et le look du lot Torche/Jet restent des preuves distinctes.

## Résultats reçus et relus

Le lecteur `tmp_b88cd17d` termine à **exit 0** : **60 fenêtres**, **35 327
intervalles rAF**, quatre couples et aucune modification de dimensions observée.
Les **30 fenêtres Safe**, dont douze avec une option demandée, respectent
les seuils existants. Leur p95 par fenêtre va de **16,8 à 18,3 ms**.
Équilibré reste sans SLA.

Les ratios suivants comparent chaque option à la moyenne de ses deux références
voisines, sur trois répétitions. La dernière colonne donne le p95 agrégé des
fenêtres de lissage / durée de vie ; ce sont des observations sur machine
partagée, sans verdict causal isolé.

| Profil / recette | Lissage, intervalle moyen | Durée de vie, intervalle moyen | p95 lissage / durée de vie |
| --- | --- | --- | --- |
| Safe / Torche | +0.00 à +0.01 % | -0.01 à -0.00 % | 17.8 / 17.1 ms |
| Safe / Jet | -0.00 à +0.00 % | -0.01 à +0.00 % | 17.8 / 18.0 ms |
| Équilibré / Torche | -0.08 à +2.39 % | +8.51 à +9.14 % | 18.0 / 33.4 ms |
| Équilibré / Jet | -1.02 à +0.81 % | +8.54 à +10.97 % | 18.5 / 33.4 ms |

La durée de vie augmente les intervalles moyens Équilibré de **8,5 à 9,1 % sur
Torche** et de **8,5 à 11,0 % sur Jet**. Le lissage reste près du plafond de
60 Hz ; la répétition Torche/Équilibré à +2,39 % reste conservée. Les petites
variations négatives ne sont pas présentées comme des gains d’optimisation.
Aucun défaut n’est promu. Le look reste non approuvé et le mouvement actif à
vitesse normale est la prochaine intention locale.

Les deux cas Safe viennent du premier passage, les deux Équilibré de la reprise.
Le runtime et les sorties sont attestés au début et à la fin de chaque couple ;
les protocoles distincts et l’échec de hauteur sont relus. Aucun build nouveau
n’est nécessaire pour ces changements QA/documentaires. Les reçus et snapshots
sont rassemblés dans `evidence-scoped-r1/` ; son index SHA-256 constitue la preuve
de copie. L’archive est une preuve bornée, pas un paquet autonome.

## Fichiers

- [Runner](../scripts/run-native-full-viewport-cost.mjs).
- [Lecteur indépendant](../scripts/review-native-full-viewport-cost.mjs).
- Reçus : `artifacts/native-full-viewport-cost-2026-10-13/`.
- Référence précédente : [mesure historique avec profiler ouvert](./CALIBRATION_VIE_FLAMME_ET_PAUSE_R1_2026_10_13.md).
- Suite produit : [bilan Fire Pro / Houdini et roadmap](./BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md).
