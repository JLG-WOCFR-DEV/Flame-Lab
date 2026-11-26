## 24 octobre 2026 — C34 : dépôt Flame Core v2 uniquement

Retire les sources, ressources et tests legacy, consultables au tag `legacy-final`.
Conserve les trois entrées v2, déplace les modules partagés dans `src/shared`,
retire le menu legacy d’Electron et contrôle la fermeture transitive des imports.
Réduit les dépendances, la documentation et la validation au produit v2.
Voir [C34](docs/refonte/journal/C34.md) pour les chiffres et vérifications.

## 20 octobre 2026 — vague 8 : accessibilité, app empaquetée, premier chargement

- [C30](docs/refonte/journal/C30.md) : studio utilisable au clavier et annoncé
  aux lecteurs d’écran (focus, noms, contrastes, aide des raccourcis), vérifié
  par `app:a11y`. Les lecteurs d’écran réels ne sont pas testés.
- [C31](docs/refonte/journal/C31.md) : app macOS empaquetée non signée, studio
  et liens `flame-lab://` vérifiés par le vrai LaunchServices (19/19), avec
  restauration du gestionnaire d’origine.
- [C32](docs/refonte/journal/C32.md) : audio, décors GLB, tiroir Expert et photo
  chargés à la demande. Le code initial baisse de 8 %, sans gain de délai
  mesurable en local (36/36 mesures sous 2 s).

## 20 octobre 2026 — C27/C28, prise du feu de Bois et navigateurs macOS

[C27](docs/refonte/journal/C27.md) accélère la prise du feu visuel de Bois et
stabilise sa hauteur tardive ; les remesures passent à nouveau la règle C22
et le critère de fluidité sur le Mac M4 partagé sous Chrome. Le rendu n’a pas
été rejugé par l’utilisateur après cette retouche.
[C28](docs/refonte/journal/C28.md) qualifie démarrage, rendu et fluidité sur
Edge et WebKit Playwright pour Bois, Torche et Bougie en M, et vérifie le
message sans WebGPU. Le délai de Bois reste non garanti sous Edge et dépasse
la cible sous WebKit ; Firefox et Safari réel restent non qualifiés.
La version active reste `0.7.0-alpha.1` ; [C29](docs/refonte/journal/C29.md)
réconcilie la documentation avec ces preuves.

## 19 octobre 2026 — 0.7.0-alpha.1, Flame Core v2 par défaut

La version devient active après accord utilisateur ; le studio Flame Core v2
est le produit par défaut et le legacy reste gelé sous `legacy.html`.
Voir le [bilan §6](docs/refonte/BILAN_ET_REFONTE_2026_10_17.md#6-état-au-19-octobre)
et les journaux [C21](docs/refonte/journal/C21.md), [C22](docs/refonte/journal/C22.md),
[C23](docs/refonte/journal/C23.md), [C24](docs/refonte/journal/C24.md) et
[C25](docs/refonte/journal/C25.md) pour les qualifications, l’accord visuel,
les remesures et leurs limites. Les formats et données historiques sont conservés.

## 17 octobre 2026 — phase 0, sauvegarde du plan produit

État de travail sauvegardé localement, études R2 grain/déplacement gelées sauf nouvelle hypothèse. Le plan fun et réalisme guide les lots ; preuves historiques et gate Windows conservées.

## 17 octobre 2026 — phase 1, premier accueil

Choix Économe automatique séparé de la préférence utilisateur, transitions avec aperçu, accueil Bois allumé, barre simplifiée et mode Simple/Expert. Validation projet, TypeScript et parcours Chrome locaux ; accueil courant relu à état prêt +3 s, délai de navigation et limites sous charge publiés.

## 17 octobre 2026 — phase 2, réalisme livré dans sa portée

Moyenne temporelle du volume séparée du décor, cœurs A/B plus clairs, base bleue de la Bougie retenue, lumière et braises au temps simulé. Nouveaux looks AgX et halo discret en Fluide, choix explicites des fumées/Braise/Bougie conservés ; anciens fichiers inchangés, détail Expert sans promotion par défaut. Warp facultatif refusé et retiré.

## 17 octobre 2026 — phase 3, échelle et bibliothèque

Recettes et scènes guidées isolées des réglages précédents, hauteurs et cadrages calibrés. Bougie au domaine resserré approuvée par l’utilisateur ; atlas de 48 images et reçus renouvelés seulement pour les cartes modifiées. Profils bas et stock fini conservés.

## 17 octobre 2026 — phase 4, outils de jeu

Lance et Allumette, consommation prescrite, eau/vapeur, souffle, explosion, son, trois défis et photo/clip livrés dans leurs portées locales. Bakes et continuations contrôlés par lot ; effets VFX sans revendication physique. Audition subjective et annulation au masquage natif de l’onglet restent à qualifier.

## 17 octobre 2026 — phase 5, mesures et finition

Disque de source masqué dès la création ; défaut et accueil mesurés dans l’app compilée, en Fluide et Équilibré. Sous charge partagée, garde relative Fluide <10 % passée mais cible p95 20 ms manquée ; chiffres et refus publiés. Documentation synthétisée, version `0.6.7-alpha.1` proposée sans application ; gate Windows et couplage causal ouverts, commits locaux sans push.

## 12 octobre 2026 — exports moteur avec cache lumineux

## 12 octobre 2026 — couverture alpha des exports R2/R5

Décors noirs opaques et fumée non éclairée conservent leur couverture dans
les PNG, atlas et stills ; lecture RGBA8 2D réservée aux exports, device partagé
et rollback. 24 PNG, 35 cas cache en développement et trois scènes natives Safe
PASS. Nouveau build c9f0/4465 ; R0b et qualification globale restent ouverts.

35 recettes/profils, restauration GPU/CPU et continuation PASS ; 140 images
et 210 buffers bruts relus. Outils QA uniquement, runtime et formats inchangés.
Cache natif/réimport GPU, matte/look, coût complet et Windows ouverts.

## 12 octobre 2026 — scènes guidées dans Three.js

Quinze paires natives, cinq profils, replay GPU/CPU et 75 PNG relus ;
trois consommateurs compilés Safe PASS. Outils QA uniquement, runtime et
formats inchangés ; annulations, assets et hôte préservé contrôlés.

## 12 octobre 2026 — exports des scènes guidées R5

Nappe/Bois/Pièce × cinq profils natifs : quinze parcours, 135 téléchargements,
960 PNG sur 32 s, assets et restauration des stills relus PASS. Readiness
collision observée après les actions, premier échec conservé, aucun changement
runtime ou format. Alpha de luminosité, coût, cache et Windows restent ouverts.

## 12 octobre 2026 — lumière hôte dans l’exemple Three.js

Spot blanc et routage temporaire layer 10 pour rendre la fumée froide lisible ;
20 cas/440 PNG/60 paires de champs exactes, deux consommateurs compilés et
exception/réimport PASS. Aucun changement runtime principal ou format ;
comparaison/réseau échoués conservés, coût et Windows non qualifiés.

## 12 octobre 2026 — couverture native des exports R5

Quatre sources × cinq profils par défaut : 20 parcours, 180 téléchargements
et 480 PNG relus PASS sur db3b/a188 inchangé. Paramétrage des harnesses et
lecteur de matrice avec dix gardes de corruption ; échec de capture initial
conservé, cause non établie. Pas de qualification performance/caches/Windows.

## 12 octobre 2026 — exports des sources et intégration R5

Runtime db3b/a188 conservé : 20 checkpoints + quatre séquences longues GPU,
20+2 intégrations et deux consommateurs compilés PASS. Jet/Fumée Safe :
18 téléchargements et 48 PNG relus, HTML et Blender CPU PASS. Outils de
qualification paramétrés par paire/build attendu ; preuves historiques conservées.
Pas de qualification native des cinq profils, caches opt-in, physique ou Windows.

## 12 octobre 2026 — R0b courant et coût ancré R2d

Défaut db3b/a188 recertifié : 80 fenêtres, 97 JSON et 93 611 rAF relus ;
40 Safe passent les seuils, Équilibré garde ses ralentissements sans SLA.
Coût R2d à champs tenus : 4 840 frames, dispersion/NO-GO de promotion,
prototype off. Runtime inchangé ; exports, coût complet et Windows ouverts.

## 12 octobre 2026 — volume sans lampe analytique R2

Le mode transmittance exécute émission/extinction quand la dernière lampe
analytique disparaît. Guard NodeMaterial vide identifié, contexte TSL public
et rollback interne ; legacy préservé. Rouge/vert, 320 PNG/160 A/A et parité
moteur/cache passent localement ; qualification native et R0b à recertifier.

## 11 octobre 2026 — baseline native R0b

Matrice 8×2/80 fenêtres sur 64a3/6d4b et 97 JSON relus indépendamment PASS.
Safe respecte ses seuils ; Équilibré reste mesuré sans SLA et conserve ses
ralentissements. Runtime inchangé ; autres profils/options et Windows ouverts.

## 11 octobre 2026 — Filtre léger R2

Option manuelle de gaussien 0,18 dans Rendu et la palette ; budgets demandés
conservés, quatre boutons en 2×2, presets de bibliothèque et défaut inchangés.
Native Safe/Équilibré, 40 A/A, fichiers reçus et retour exact PASS ; parcours
complet rejoué, vingt A/A supplémentaires. Coût Safe en hausse, option opt-in ;
simulation/formats inchangés, baseline finale et Windows ouverts.

## 11 octobre 2026 — étude du grain du jet R2

252 PNG à champs figés et 720 frames de coût : réduire le décalage de rayon
laisse des stries Safe et ne restaure pas les langues. Variantes non retenues,
rendu livré inchangé ; grain/détail et gates finales restent ouverts.

## 11 octobre 2026 — répétabilité des captures Look R0a

A/B sur frames Three distinctes, avec copie de l’image avant présentation et
restitution du callback d’origine. 180 paires A/A identiques, cinq A/B
différentes ; erreurs, resize, restitution du still et reprise natives PASS
sur cab8/2b21. Simulation et formats inchangés ; gates finales ouvertes.

## 11 octobre 2026 — comparaison de prises R5a

Captures A/B en pause avec sources, forces, caméra, profil et temps simulé ;
écarts de contexte affichés, noms et cadrage de A disponibles, ZIP PNG +
rapports v1 reçu et décodé. Annulation/erreur conservent la prise précédente.
Aucun changement moteur ou format scène 8/configuration 1/bundle 2.
Validation projet, typecheck, build et natif PASS ; Look A/A reste identique.

## 11 octobre 2026 — prévisualisation des recettes R5a

La bibliothèque se replie au lancement ; réouverture et masquage conservent
le focus clavier. Chargement/restart restent à zéro en pause. Cinq parcours
natifs et dix PNG reçus PASS sur e9f8/41b8 ; formats et recettes inchangés.
Les qualifications de champs/exports antérieures gardent leurs builds.

## 11 octobre 2026 — calibration de présentation des sources

Fumée soufflée : lampe chaude supprimée, éclairage de scène renforcé. Jet :
intensité 26 et étendue 3,5 ; caméra horizontale de face dans la salle. Valeurs
déjà enregistrées conservées, budgets et formats inchangés. Captures/champs
appariés et reçus natifs PASS ; coût dispersé et gates ouvertes.

## 11 octobre 2026 — qualification des sources dans Three.js R5c

Quatre recettes × cinq profils dans un hôte à renderer/device partagés :
paramètres et forces conservés après 300 pas et réimport. Les deux paires
natives jet/fumée sont reçues, chargées et réexportées par l’exemple compilé.
Nouveaux gardes CPU figés et lecteurs indépendants ; aucun changement runtime
dans ce lot. Validation visuelle, performance finale et Windows restent ouverts.

## 0.6.6-alpha.3 — prototype de lampes GPU — 2026-10-10

## 11 octobre 2026 — provenance des sources et séquences R5b

Les sidecars décrivent la scène froide réelle par émetteur, avec provenance
versionnée 1, sans modifier document 8/bundle 2 ni ajouter de lecture GPU.
Checkpoint des quatre recettes sur cinq profils, quatre séquences longues Safe,
jet/fumée natifs, lecteurs et imports Blender PASS ; régressions défaut/forces
PASS. Voir la [qualification R5b](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md).

## 11 octobre 2026 — sources directionnelles R5a

Quatre recettes natives (jet animé, vortex, impulsion, fumée soufflée), origine
et direction locales, propulsion et balayage en temps simulé. Writer/autosave 8,
lecteurs 1–7 ; forces 7 préservées, bundle 2 inchangé. CPU/GPU local et native
PASS, 40 PNG reçus ; exports/forces par défaut rejoués. Matrice finale, cinq
profils et Windows/NVIDIA restent ouverts. Voir le [dossier de preuve](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md).

## 2026-10-11 — Forces R5a

- Vent, Vortex, Impulsion : huit forces, calendrier simulé, variante GPU
  uniquement active pendant leurs intervalles. Défaut vide/noyau historique.
- Scène/autosave7, migration1–6, bundle2 ; validation et isolation historique.
- Édition, focus à la limite8, champs lisibles et sauvegarde/export natifs
  qualifiés localement. Recettes animées, matrice finale et Windows ouverts.


- Couleur de lampes tirée du gaz courant et de sa loi d’émission ; partage
  décor/volume sans readback normal, deux dispatches et buffers bornés.
- Options transitoires, défaut désactivé ; invalidation/rollback et destruction
  explicites, sans nouveau format de scène ou d’export.
- Prototype artistique ; jet sans émetteur, calibration et qualification complète
  restent ouverts. Détails : `docs/PROTOTYPE_ECLAIRAGE_R2D_2026_10_10.md`.

## 0.6.6-alpha.3 — séquences PNG — 2026-10-10

- Export Animation : atlas existant ou ZIP de PNG numérotés et manifeste de
  cadence ; limites de 256 images / 256 Mio, sans changer scènes ou bundles.
- Annulation pendant la restauration finale empêche encore le téléchargement.
- Bake long terminé, sept téléchargements natifs et lecture à la cadence
  mesurée ; états disponibles restaurés après succès/erreur/annulation.
- Import de la séquence reçue dans Blender 5.2.1 LTS, trois rendus CPU et
  réouverture du projet. Qualification locale Safe/Torche et nappe GPU,
  pas de certification globale, physique ou Windows/NVIDIA.
- Détails : `docs/SEQUENCES_PNG_R5B_2026_10_10.md`.

## 0.6.6-alpha.3 — calibration et optique expérimentale — 2026-10-10

- Roadmap R0–R7 avec IA/effort, dépendances et journal d’exécution, enrichie
  par l’audit réel de Fire Pro et l’étude Houdini.
- Campagne Torche/jet à horloge fixe : sept ablations, quatre checkpoints,
  56 captures et 112 champs archivés avec empreintes et nettoyage.
- Option transitoire de rendu par durée de vie, désactivée par défaut :
  émission/absorption liées, intégrale homogène, occupation indépendante
  de fumée et fallback au rendu historique après restore/reset.
- Tests CPU et shader réel Chrome/Apple Metal Safe ; rollback et restauration
  identiques en pixels. Qualité visuelle, autres profils, exports et fluidité
  globale restent ouverts. Aucune certification physique ou Windows/NVIDIA.

## 0.6.6-alpha.3 — pièce VFX en coupe et enveloppe statique — 2026-10-03

- Décor `piece-v2.gltf` : plafond et façade invisibles à l’écran, présents
  dans les collisions ; porte et fenêtre ouvertes. Le mobilier seul émet.
  Décor v1, nappe et bois conservés. Recette de foyer ajustée pour rester
  lisible avec le masque solide, sans modèle de ventilation ou de combustion.
- La restauration explicite attend le champ collision prêt. Affichage des
  matériaux réversible avec leur alpha et profondeur d’origine, y compris
  les copies de présentation du bois créées pendant un masquage.
- Fixtures CPU sur trois grilles, coût borné, cas scellé, restauration
  asynchrone et bundles v1/v2 de décor testés. Observation native macOS et
  diagnostic ponctuel : pénétration et fumée dans solide restent non nulles.
  Confinement étanche et incendie de bâtiment non qualifiés.

## 0.6.6-alpha.3 — trois cadrages par scène guidée — 2026-10-03

- Ensemble, détail de la surface/des bûches/du mobilier et Panache sont
  accessibles dans chaque guide, avec activation clavier et garde pendant
  les opérations de scène. La commande caméra existante est réutilisée.
- Aucun allumage, replay, saut temporel, changement de source ou nouvel état
  de scène ; vues personnelles A/B/C conservées. Revue native des trois
  recettes et ajustement du foyer masqué par la palette d’outils. Chapitres,
  comparaison, sorties et qualification de la pièce restent ouverts.

## 0.6.6-alpha.3 — charbon et braises de surface — 2026-10-03

- Le bois VFX présente des plaques mates et des fissures incandescentes,
  avec une projection locale sans UV. Le stock, l’allumage, la chauffe,
  le refroidissement et la géométrie gardent leur modèle actuel.
- Masque partagé 128² généré une fois, matériaux réversibles, libération
  au dernier binding. Pas de volume ou dispatch de simulation ajouté.
  Tests de raccord réel, coût borné, partage, refroidissement et teardown ;
  compilation et observations natives macOS. Pyrolyse, érosion et coût runtime
  ne sont pas qualifiés.

## 0.6.6-alpha.3 — transport accessible dans Fluide — 2026-10-03

- Le choix existant semi-lagrangien/MacCormack passe de Rendu à Fluide,
  visible en Création et Labo, avec coût et caractère expérimental explicites.
  Stable reste le défaut. Rendu et son Réinit. ne réappliquent plus ce choix.
- Sélecteur contrôlé, options invalides/identiques, restauration et ancien
  snapshot Rendu testés ; choix au clavier natif, retour de panneau et replay
  Nappe froid vérifiés sur macOS. Aucun changement GPU ou de format de scène.
  Les essais visuels à temps distincts ne constituent pas une baseline.

## 0.6.6-alpha.3 — budget de rayon dans le domaine — 2026-10-03

- En transmittance, les pas de rendu couvrent le segment dans la boîte du
  domaine ; le trajet vide depuis la caméra ne consomme plus le même budget.
  Axes parallèles protégés, segment vide de longueur nulle, mode classique
  conservé. Aucun changement de source, simulation, texture ou readback.
- Cas géométriques et compilation native macOS vérifiés. Sur une nappe figée
  Fluide, l’écart image 40/128 pas baisse de 30 % dans la zone observée ;
  ce chiffre ne mesure ni la performance ni la fidélité physique. La forme
  diffuse des langues et la qualification sur d’autres scènes restent ouvertes.

## 0.6.6-alpha.3 — relief du front de nappe — 2026-10-03

- Atténuation basse VFX moins forte pendant l’émission du film chaud,
  facteur bas borné à 0,35, retour au graphe historique sur prédicat inactif.
  Un uniforme dérivé avant le submit ; aucun dispatch ou readback ajouté.
- Régression de l’encodeur sur les transitions chaud/inactif ; observations
  natives Économe/Fluide et recette Nappe complète. Grain et diffusion restent
  ouverts ; scènes mixtes, performance et physique ne sont pas qualifiées.

## 0.6.6-alpha.3 — couleur du front de nappe — 2026-10-03

- Pic de couleur corps noir 2600 dans la recette Nappe, au lieu de 3800.
  Le constructeur conserve ce choix de recette ; Bois et Pièce gardent 3800.
  Intensité, exposition, champs et source sont inchangés.
- Deux paires natives en pause Économe/Fluide réduisent la zone crème.
  Tests de recette, variantes préparées et reprise bundle v2 conservés.
  Réglage artistique ; forme des langues, grain et qualification restent ouverts.

## 0.6.6-alpha.3 — préparer et suivre la nappe — 2026-10-03

- Largeur, profondeur, réserve et allumage réglables en brouillon ; application
  explicite à froid, sans recharge pendant une séquence. Repréparer conserve
  les réglages appliqués, et Annuler retrouve le document précédent.
- Réserve VFX observée sur le champ CPU partagé, plafonnée au dépôt initial.
  Une seule visite de l’empreinte à la cadence des métriques, aucun readback.
- Plaque fixe de deux triangles avec la texture de présentation existante.
  Le disque du décor est masqué de façon réversible ; dimensions et déplacement
  du décor ne coupent ni ne déplacent la nappe affichée. Documents v6 et bundle
  v2 inchangés ; recette paramétrée couverte par un aller-retour portable.

## 0.6.6-alpha.3 — foyer de bois à réserve VFX — 2026-10-03

- Allumage décalé de quatre bûches, réserve finie, noircissement et braises
  avec refroidissement. Séquence artistique prescrite, sans pyrolyse ni
  changement de masse, géométrie ou collisions.
- Dose locale sur les échantillons sélectionnés, injection uniforme coupée.
  Le plafond combiné aire/mouvement de l’accumulateur atomique est conservé ;
  les sources historiques gardent leur comportement et un resolve partagé.
- Guide de réserve, arrêt et repréparation ; état CPU préservé en session.
  Document/autosave v6, lecteurs v1–v5 et bundle v2 ; blocs invalides et
  checkpoint manquant ne peuvent pas recharger silencieusement le bois.

## 0.6.6-alpha.3 — couleur du gaz refroidi — 2026-10-03

- Fenêtre artistique sur l’émission corps noir : les rouges refroidis sont
  atténués, avec conservation des cœurs chauds. La LUT de chromaticité,
  l’exposition, la palette libre et les champs restent inchangés.
- Le menu indique « Corps noir (couleur) ». Aucun format, ressource GPU ou
  readback ajouté ; une opération smoothstep et un produit dans le shader.
- Deux paires natives figées à 1,83 et 5,68 s vérifient le signal de couleur
  et la conservation des cœurs. Le rendu reste VFX ; grain et pied clair
  sont ouverts, sans qualification physique ou de performance.

## 0.6.6-alpha.3 — visibilité des champs restaurés — 2026-10-03

- La restauration des champs reconstruit leur grille grossière de densité
  et température avant le rendu. Un volume en pause n’est plus masqué par
  la grille vide du nouveau moteur ; le temps simulé reste figé.
- Une passe GPU existante s’exécute sur cette opération explicite. Aucun
  readback ou travail par frame ajouté. Test rouge/vert du vrai restore et
  observation native Économe puis Fluide ; formats et champs préservés.

## 0.6.6-alpha.3 — scènes froides sans IBL — 2026-10-03

- Économe conserve l’IBL désactivée et utilise un appoint plus lisible avec
  les deux lumières de surface existantes. Le même repli s’applique lorsque
  l’environnement optionnel n’est pas disponible ; le look avec IBL est conservé.
- L’exposition, le spot, les lumières des flammes, la grille et les options
  du profil restent inchangés. Aucun dispatch, readback ni lumière ajouté.
- Test rouge/vert sur la scène réelle CPU et comparaison native de la Nappe
  à bookmark identique. Bois et pièce froide vérifiés localement en Économe.
  Ce réglage artistique n’est pas une calibration physique ou de performance.

## 0.6.6-alpha.3 — cadrage lors des changements de qualité — 2026-10-03

- Le transfert de session conserve la caméra courante : position, cible, champ
  de vision et vol libre. La vue est réappliquée après la restauration du domaine
  et des champs ; le cache sans champs GPU la conserve également.
- Tests du vrai capture/restore moteur et parcours natif Fluide ↔ Économe
  vérifiés. Aucun readback ajouté ; cette pose reste en mémoire et ne change
  ni le document v5 ni le bundle v2. Les bookmarks restent indépendants.
- Réserve observée pendant la comparaison : le décor froid est trop sombre
  en Économe, corrigé dans le lot d’appoint sans IBL ci-dessus. Chapitres et
  export des scènes restent à améliorer.

## 0.6.6-alpha.3 — dissipation après arrêt des sources — 2026-10-03

- Le chemin sans émission ni réaction publie désormais le gaz advecté dans
  le champ affiché. Feu et fumée ne restent plus figés après l’arrêt d’une
  source. Aucune injection ni résolution atomique supplémentaire n’est ajoutée.
- La copie ajoute une passe volumique au sous-pas inactif. Tests du scheduler,
  contrôle complet, typecheck et build passent ; dissipation observée localement
  en Économe/Fluide. Performance et parité GPU restent à qualifier.

## 0.6.6-alpha.3 — présentation du film fini — 2026-10-03

- Les primitives sélectionnées du décor montrent le stock froid, la chaleur
  locale et le résidu du film CPU. L’empreinte persiste après épuisement sans
  modifier les quantités simulées ni créer un second réservoir.
- Une texture partagée et des matériaux réversibles suivent sélection,
  restauration et reset. Les groupes non sélectionnés et instances partageant
  une géométrie sont préservés ; les ressources de présentation sont libérées.
- Froid/front/résidu et Repréparer observés dans le navigateur macOS. Aspect
  liquide, pied blanc, panache rouge, exports du film et matériau glTF complexe
  restent ouverts. Aucun résultat physique ou de performance n’est revendiqué.

## 0.6.6-alpha.3 — nappe guidée à stock fini — 2026-10-03

- La recette Nappe prépare un film froid fini et chauffe un seul bord. Son
  front suit le temps simulé ; les anciennes émissions de surface et de volume
  sont désactivées pour cette source. Aucun stock n’est ajouté par sous-pas.
- Le document v5 conserve la définition `finite-floor-film-source-v1` ; les
  lecteurs v1–v4 gardent leurs sources historiques. Le bundle reste en v2.
  Les blocs invalides sont rejetés avant enregistrement des assets.
- Reset et préparation froide reconstituent explicitement le stock. Une reprise
  sans canaux de film ne le recharge pas. Les snapshots de session le préservent.
  Badges, guide et compteur observent le front indépendamment de la timeline.
- Parcours local observé en Fluide et Économe : froid, front, arrêt de la source.
  Rendu du film sur le décor, grain Économe, bois, exports des canaux de film,
  parité GPU et qualification de performance restent ouverts.

## 0.6.6-alpha.3 — raccord du film au volume — 2026-10-03

- Le film chaud déposé au sol injecte chaleur et fumée dans les premières
  cellules du gaz depuis un masque R8 dérivé du stock, de la chaleur et de l’eau.
  Les cellules froides, trop mouillées ou trop pauvres cessent cette injection.
- Les variantes de resolve restent paresseuses. Film, surfaces et capsules
  partagent une seule résolution atomique par sous-pas ; aucun readback n’est
  ajouté. Désactiver les interactions libère le raccord et conserve le rollback.
- Le masque se reconstitue depuis le snapshot CPU existant. Aucun nouveau
  format sérialisé ni réservoir de carburant de gaz n’est créé par ce raccord.
  Les capsules conservent leur réaction VFX historique distincte.
- Le front est observé dans le navigateur macOS sur une scène sans émetteur ;
  la préparation de la nappe guidée, la lisibilité des états et la qualification
  de performance restent ouvertes.

## 0.6.6-alpha.3 — front du film VFX — 2026-10-03

- L’allumage du film au sol reste dans le rayon du geste, puis la chaleur avance
  par quatre voisins et par pas simulé fixe. Les taches séparées restent
  indépendantes ; eau et stock VFX bornent la progression.
  Chauffer en pause ne dépense plus le stock initial de carburant.
- Le maintien chauffe ou dépose au pas simulé sans dépendre des nouveaux
  mouvements du pointeur. Le film suit les pas réellement encodés, y compris
  après une surcharge, et reste figé en pause. Son packing est effectué une
  seule fois après les sous-pas d’une image.
- Le scratch CPU est préalloué et reconstruit après restauration du snapshot
  existant. Aucun nouveau kernel, readback ou format de scène n’est ajouté.
  Le raccord de la nappe guidée et de son émission au film reste à faire.

## 0.6.6-alpha.3 — ciblage des scènes — 2026-10-03

- Les gestes distinguent les surfaces émettrices sélectionnées du décor, y
  compris les groupes de matériaux d’un même mesh. Dalle, bidon et murs
  n’allument plus la source entière ; un geste maintenu suit la cible courante.
- Le rayon s’affiche comme une empreinte projetée sur la surface visée, avec son
  nom et la portée du geste. L’allumage d’une surface émettrice annonce la source
  VFX entière. L’action clavier vise les bornes de la source sélectionnée.
- Le chargement d’une scène annule les gestes en attente et retire leurs
  marqueurs et lumière temporaires, sans allocation ni dispatch supplémentaire
  de simulation. Le film sauvegardé est restauré par le parcours existant.

## 0.6.6-alpha.3 — scènes guidées VFX — 2026-10-02

- La bibliothèque distingue Effets et Scènes. Nappe de carburant, foyer de bois
  et pièce ouverte arrivent froids, en pause, avec un décor local et un cadrage.
- Un guide permet d’allumer, couper les sources et repréparer. Le chargement
  vérifie le SHA-256 avant mutation et s’inscrit dans l’historique logique.
  Les décors voyagent dans le bundle existant, sans nouveau schéma.
- La source volumétrique de repli et la lumière suivent les surfaces sélectionnées.
  Le socle et les murs non émetteurs ne gonflent plus le panache ; une sélection
  vide n’émet plus. Le cache de pose et les bornes de collision restent distincts.
- Rendu encore à qualifier : grain, pied lumineux et hauteur du panache.
  Pas de consommation du bois, d’écoulement liquide ni de ventilation physique.
  La gate Windows/NVIDIA reste inchangée.

## 0.6.6-alpha.3 — cadrage du Panache — 2026-09-22

- La caméra du Panache cadre la colonne (2,2 / 2,9 / 7,6, vise 2 m).
  Portance 4,6, sans vent latéral. Le pied chaud sans flamme s’amincit
  sur 70 cm. Le solveur ne change pas. L’affiche et l’atlas du Panache
  ont été recapturés.

## 0.6.6-alpha.3 — colonne décollée — 2026-09-22

- Une fumée chaude sans flamme s’amincit sur les 32 cm au-dessus du
  plancher (`buoyant-smoke-floor-gap-v1`). Le contact du Panache
  s’allège sans effacer la colonne. La fumée froide, la braise et le
  feu allumé gardent leur pied. La densité stockée ne change pas.
  Rollback : ne pas multiplier la densité par ce gain.

## 0.6.6-alpha.3 — langue de flamme — 2026-09-22

- Les pointes refroidies d’un feu allumé restent lisibles
  (`cool-tongue-shoulder-v1`). Le cœur chaud suit toujours
  `température^étendue`. La fumée sans flamme et la braise basse ne
  gagnent pas de langue. La température stockée ne change pas.
  Rollback : ignorer l’épaule (`FIRE_TONGUE_MEET` inutilisé).

## 0.6.6-alpha.3 — tache de sol — 2026-09-22

- La lumière de flamme ne descend plus sous 2,05 en Y local
  (`floor-clearance-v1`). Le disque au sol ne pose plus un hotspot à 35 cm.
- L’albedo brûlé du plancher Fluide reste sous 1 (`warm-stain-v1`). Rollback
  lumière : renvoyer le centre local. Rollback tache : `1.35, 0.5, 0.08`.
- Le plafond du pied couvre la graine du disque (1,65 m) dès que la flamme
  est tiède et intense, et garde 8 % au contact. La braise basse et la fumée
  sans flamme restent. Le film de combustible reste en dehors.

## 0.6.6-alpha.3 — nappe, colonne et pied de flamme — 2026-09-21

- Fumée froide : domaine large et bas (22×8×16), suie lourde, vent latéral.
  Panache : domaine plus haut (14×16×14), colonne légère, peu de vent, caméra
  reculée. Le clic cadre la caméra de la carte. Le solveur Volume3D est inchangé.
- La bibliothèque d’effets défile quand les cartes dépassent le panneau.
- Le cœur chaud collé au sol est plafonné dans le rendu
  (`hot-core-floor-band-v1`). La température stockée ne change pas. La braise
  basse et le film de combustible au sol restent. Rollback : `mul(float(1))`.

## 0.6.6-alpha.3 — recapture Panache et preuves look — 2026-09-19

- Panache recadré plus près, colonne plus dense ; distinct de la mare Fumée
  froide. Encore doux à 64×64×128.
- QA bibliothèque relancée : jitter Safe 0,4 (moins de sable, voxels restent),
  axes de grille bronze. `depthWrite` inchangé.

## 0.6.6-alpha.3 — contre-revue look fumées / Safe / grille — 2026-09-19

- Fumée froide : suie lourde au sol (`smokeWeight` 0,18, flottabilité 1,15).
  Panache : colonne légère, caméra de côté reculée. Plus le même blob.
- Jitter Safe spatial réduit (`SAFE_SPATIAL_JITTER` 0,4). Pas de jitter
  temporel, budgets 40 pas / 0,42 inchangés. Rollback grain : `mul(1)` ;
  rollback bandes : `float(0.5)`.
- Axes de grille plus sombres (`0x6e5a44`, `renderOrder` −1). Les limites
  restent `0xf0b16f`. Ce n’est pas un correctif `depthWrite`.

## 0.6.6-alpha.3 — lisibilité et bibliothèque VFX — 2026-09-19

- Grille du sol, limites et contours indépendants ; nouvelles scènes sans
  grille/contours. Document v4, migration v1–v3 et bundle v2 conservé.
- Disque source sans remplissage, toujours sélectionnable ; repère discret
  optionnel. Sol moins réfléchissant et éclairage par défaut atténué.
- Départ spatial fixe des rayons Safe pour atténuer les bandes ; extinction
  de fumée liée à la densité dans le composite transmittance (artistique,
  non calibrée), avec rollback legacy.
- Six recettes de capture moteur, masters et atlas déterministes ; bibliothèque
  carrée, lecture à l’interaction, un seul atlas décodé, motion réduit/touch,
  erreurs média et repli après application en Création.
- Roadmap IA/effort et relais manuels Grok : `docs/ROADMAP_QUALITY_2026_09_19.md`.
  Les certifications historiques ne certifient pas ce nouveau diff.

## 0.6.6-alpha.3 — tube de jet collimaté — 2026-09-19

- Un jet rapide ne subit plus la portance d’un feu de camp : la flamme reste
  sur l’axe jusqu’à ce qu’il cale et s’évase. CPU miroir
  `horizontal-momentum-buoyancy-hold-v1`. Ce n’est pas une chimie.

## 0.6.6-alpha.3 — champignon d’impact — 2026-09-19

- Le lance-flammes reste étroit à la buse, accélère, et s’évase à l’impact.
  Une pose d’émetteur (mur cube) peut être posée via l’API de test pour les
  captures. Ce n’est pas une cut-cell mobile.

## 0.6.6-alpha.3 — look ciné du jet — 2026-09-19

- Le feu chaud s’éclaire tout seul (moins d’atténuation par la key light),
  cœur plus clair. Le sol studio est sombre et plus miroir ; une lumière
  ponctuelle suit le lance-flammes et éclaire les parois. Preset Cinéma :
  corps noir 2600 K. Ce n’est pas une réflexion volumétrique du feu.

## 0.6.6-alpha.3 — lance-flammes collimaté — 2026-09-18

- Le jet est plus rapide, plus étroit à la buse et s’évase en champignon à
  l’impact. La chaleur reste dans le cœur ; la fumée visuelle se concentre
  au bout. Ce n’est pas un lance-flammes physique ni un solveur type EmberGen.

## 0.6.6-alpha.3 — flaques conservées au changement de qualité — 2026-09-16

- Eau, carburant et chaleur au sol voyagent avec le snapshot de session lors
  d’un changement de profil. Reset, import et `.flame-scene` restent sans ce
  film. Rééchantillonnage bilinéaire 128↔256, pas une conservation de masse.

## 0.6.6-alpha.3 — nappe Fluide au sol — 2026-09-15

- Sur Fluide et plus, le plancher TSL mélange aussi le film 2D carburant/chaleur
  (canaux G/B) à la dye 3D. Allumer embrase la nappe connectée ; l’eau l’étouffe.
  Ce n’est pas une combustion physique.

## 0.6.6-alpha.3 — qualité mémorisée — 2026-09-15

- Le dernier profil Qualité (Économe compris) est mémorisé dans ce navigateur.
  Les campagnes et `?quality=` restent prioritaires. La palette ⌘K propose
  Économe.

## 0.6.6-alpha.3 — nappe allumée au sol — 2026-09-15

- Allumer et le lance-flammes embrasent visuellement la nappe de carburant
  connectée sur le plancher Économe ; l’eau l’étouffe. Propagation 2D bornée,
  pas une combustion physique ni un graphe 3D.

## 0.6.6-alpha.3 — flaques Économe et repli machine faible — 2026-09-15

- En **Économe**, le plancher n’utilise plus un matériau gris nu : une albedo
  CPU 128² (ardoise, film d’huile, flaque humide) reste visible sans échantillonner
  le volume 3D. Eau, carburant et lance y déposent ; Fluide et plus gardent le
  film TSL + tache d’eau seule. Ce n’est pas une flaque SPH.
- Le repli auto Fluide → Économe couvre aussi un adaptateur logiciel
  (SwiftShader / WARP / llvmpipe) et une RAM `deviceMemory` ≤ 2 Gio, toujours
  sauf qualité déjà figée par l’URL ou une campagne. Heuristique, pas une
  certification toaster.

## 0.6.6-alpha.3 — profil Économe — 2026-09-15

- Nouveau profil Qualité **Économe** (`low`) : grille 40×40×80, 16 pas de
  raymarch, DPR 1, un seul sous-pas, sans IBL, sans film GPU au sol, sans
  particules d’interaction. Le resolve local (allumer / eau / carburant /
  lance) reste actif. Ce n’est pas une certification machine faible.
- Un adaptateur WebGPU de repli bascule Fluide vers Économe, sauf si l’URL
  ou une campagne fixe déjà `quality`. Perte de device : l’UI propose
  Économe.

## 0.6.6-alpha.3 — flaques au sol et lance-flammes continu — 2026-09-15

- Carburant et eau se lisent sur le plancher du domaine : le film `dye.a` n’est
  plus atténué au sol, et l’eau laisse une tache visuelle 2D qui s’évapore
  lentement. Ce n’est pas une flaque SPH ni une extinction physique.
- Allumer, Eau, Carburant et Lance s’appliquent pendant le maintien, pas au
  relâchement. La capsule GPU du lance-flammes reste tant que le clic est
  enfoncé : cône vers l’impact, plus chaud, jet aligné, sans sphère à la
  buse.
- Fond recommandé inchangé : Studio `#151d25` sans motif.

## 0.6.6-alpha.3 — contraste des menus natifs — 2026-09-13

- Fond sombre opaque et texte clair explicites pour les options des sélecteurs,
  y compris Qualité et Réalisme : plus de texte clair hérité sur un popup blanc.
  Les sélecteurs de qualité utilisent aussi un fond opaque au repos.

## 0.6.6-alpha.3 — stabilisation des interactions — 2026-09-13

- Restore : l’ancien alpha de remplissage ne devient plus du carburant.
  Les nouveaux champs portent `density-temperature-age-visual-fuel-v1`,
  conservé par bundle v2 et migration de profil ; formats inconnus refusés.
  Le carburant restauré reprend sa réaction VFX même sans source active.
- Préchauffage des passes jet et carburant avant le premier geste ; une erreur
  de libération d’un nœud ne bloque plus la libération des suivants.
- Parcours Electron isolé des préférences personnelles, clic caméra hors
  overlays, assertions adaptées au panneau Matière repliable et au VFX courant.
- Bilan et limites de validation : `docs/AUDIT_2026_09_13.md`.
- Oracle CPU carburant aligné sur les seuils GPU existants, avec tests aux
  frontières ; consigne du jet corrigée pour son application au relâchement.
- Perte de focus : un geste principal non validé est annulé, comme le geste
  caméra, pour empêcher son application au retour dans la fenêtre.
- Roadmap IA / effort de stabilisation, publication et validations suivantes :
  `docs/ROADMAP_RELEASE_IA_2026_09_13.md`.

## 0.6.6-alpha.3 — carburant au sol et lance-flammes — 2026-09-12

### Ajouté

- Champ de carburant visuel (`dye.a`) advecté avec le fluide, plus collant au
  sol. Une flamme voisine allume le film et le front avance. Vue debug
  Carburant. Outil Lance-flammes : jet de carburant enflammé porté par le
  fluide. Dépôt au sol sans objet.

### Changé

- Combustible ne booste plus la source VFX entière. Il dépose du carburant
  froid. Allumer et Eau marchent aussi sur le sol du domaine. Réaction
  visuelle `visual-fuel-reaction-v1`, pas une chimie C1.

## 0.6.6-alpha.3 — inspecteur domaine / collision — 2026-09-08

### Changé

- Onglet Sélection : domaine (presets, fit, tailles) et collision (activer,
  source, remplissage, glissement, mouvement) à côté de l’émetteur. En
  Création, Qualité ne garde plus que le fichier. Labo Qualité conserve le
  domaine complet. Pas de changement de solveur.

## 0.6.6-alpha.3 — layout locale G5 — 2026-09-08

### Changé

- Chrome : plus de largeurs calées sur des abréviations FR. La barre peut
  grandir, les selects qualité/réalisme suivent le libellé (`field-sizing`)
  puis ellipsis. DialKit utilise `inset-inline-end`. Visible : Création,
  Équilibré. Pas de changement de solveur.

## 0.6.6-alpha.3 — boutons-icône G1 — 2026-09-08

### Changé

- Boutons-icône : `aria-label` + tooltip `data-tip`. Raccourcis V / 1-3 / I / ⌘Z
  exposés. Title natif retiré là où il doublonnait le tooltip CSS.

## 0.6.6-alpha.3 — anneau de focus G2 — 2026-09-08

### Changé

- Rail de catégories et champ de la palette ⌘K gardent l’anneau `focus-visible`.
  Le canvas reste sans outline au repos. Pas de changement de solveur.

## 0.6.6-alpha.3 — bibliothèque d’effets — 2026-09-08

### Ajouté

- Overlay gauche Création 3D : cartes Torche / Brasier / Foyer / Braise / Fumée
  froide / Panache, filtres Tous·Feu·Fumée, preview CSS statique. Clic = préréglage
  existant ; spawn flamme au sol si la scène est vide. Pas de Blast, pas de
  readback GPU. Labo inchangé.

## 0.6.6-alpha.3 — contraste notes G3 — 2026-09-07

### Changé

- Notes, copy de panneau, puces d’aide et empty states utilisent `--fl-text-muted`
  au lieu d’un gris 40 %. Tone `ok` en vert. Pas de changement de solveur.

## 0.6.6-alpha.3 — reduced motion G4 — 2026-09-07

### Changé

- Volume3D honore `prefers-reduced-motion` : pas d’after-image GPU, orbit sans
  inertie, suivi émetteur en un pas. Le document de scène n’est pas modifié.

## 0.6.6-alpha.3 — transport 2D en barre F1 — 2026-09-07

### Changé

- Planar2D : reset et preset 60 Hz uniquement dans l’app bar. Le panneau Source
  garde les presets de scène, plus les doublons « Performance 2D » / « Vider
  le champ ». Aucun changement de solveur.

## 0.6.6-alpha.3 — Création 2D allégée F4 — 2026-09-07

### Changé

- Planar2D Création cache les sliders lab (combustion, dissipations,
  aspect/angle/arrondi d’obstacle, vue diagnostic). Labo les garde. Aucun
  changement de solveur.

## 0.6.6-alpha.3 — ombres volume opt-in D7 — 2026-09-06

### Changé

- Look : sélecteur **Ombres volume** Auto / Coupées / Forcées. Auto suit le
  profil (Fluide/Équil. off, Cinéma on). Les scènes sans clé restent en Auto.
  Pas de slider de pas d’ombre, aucun bump de schéma, aucun readback.

## 0.6.6-alpha.3 — coût GPU dans le strip E2 — 2026-09-06

### Changé

- Le strip Volume3D affiche une pastille **léger / moyen / lourd** estimée
  (grille × ray × pression × scale). Heuristique d’UI, pas un SLA ni un
  timing GPU. Aucun readback, aucun changement de solveur.

## 0.6.6-alpha.3 — Look A/B one-click D1 — 2026-09-06

### Changé

- Rendu : bouton **⇄** et commande « Look · basculer A / B » pour basculer
  entre deux looks mémorisés. Fingerprints CPU seulement. Pas de PNG côte à
  côte, aucun readback GPU.

## 0.6.6-alpha.3 — bookmarks caméra C3 — 2026-09-06

### Changé

- Les vues A/B/C (déjà persistées en localStorage) s’appliquent avec **1 2 3**.
  Maj+chiffre écrase le slot. Un statut confirme la mémorisation. Aucun
  readback, aucune ressource GPU.

## 0.6.6-alpha.3 — suivi caméra C5 — 2026-09-06

### Changé

- Le suivi d’émetteur ignore les micro-déplacements (dead-zone), amortit plus
  les grands objets, et propose une ancre **base** (défaut) ou **sommet du
  panache** dans Vue. Inactif en vol libre. Aucun readback, aucun bump de
  schéma : les scènes sans clé restent en base.

## 0.6.6-alpha.3 — axes monde optionnels — 2026-09-06

### Changé

- Vue · Aides de scène : toggle **Axes monde** (défaut off). Trois segments RGB
  au centre du plancher du domaine, affichage seulement. Les scènes existantes
  restent sans axes. Aucun readback, aucune ressource React, aucun changement
  de solveur.

## 0.6.6-alpha.3 — grille MAC 2D live en Labo — 2026-09-06

### Changé

- Le titre Labo 2D, le HUD et le snapshot de performance publient la grille
  MAC effective (`gridResolution`), plus `768²` / `768×768` en dur. Le strip
  Création restait déjà live. Aucun changement de solveur ni de densify.

## 0.6.6-alpha.3 — V3 Safe 5× recertifié exact-raf — 2026-09-05

### Mesuré

- Build desktop `a98b50ef46c4e184…` / sorties `3968906e69566df0…`, méthode
  `exact-raf-intervals-v1`. V3 Safe 5× : pass. 217/217 gestes, premier
  geste p50 68 ms, burst p95 17,5 ms, idle-after p95 17,5 ms, pic 78/512.
  Les cinq répétitions passent, y compris le repos après rafale. Seuils
  inchangés. Pas une matrice 8×2, pas Windows/NVIDIA, pas un A/B contre le
  NO-GO RV6 (autre identité de build).

## 0.6.6-alpha.3 — rattrapage de sous-pas borné au vsync — 2026-09-05

### Changé

- Si l’intervalle rAF entrant dépasse `1/48` s (~20,8 ms), le solveur Volume3D
  ne rattrape plus que deux sous-pas (16,7 ms de sim) au lieu de quatre.
  Le surplus va dans `droppedSimulationSeconds`. Le plafond nominal de 4
  reste pour les frames saines. Les seuils Safe 55 FPS / 20 ms sont
  inchangés. V3 n’est pas recertifié tant qu’une recampagne n’a pas été
  mesurée sur un nouveau build.

## 0.6.6-alpha.3 — diagnostic V3 idle-after — 2026-09-05

### Diagnostiqué

- Le NO-GO V3 Safe run 4 n’est pas un pool de particules restant ni un
  profiler coincé. Les séries exactes montrent une spirale vsync (~33 ms)
  et un rattrapage 2→4 sous-pas pendant un rendu GPU déjà au-dessus d’un
  vsync (`flame-lab-vfx-idle-after-diagnosis-v1`).
- Les seuils Safe 55 FPS / 20 ms restent inchangés. Aucune recampagne GPU.
  Les JSON historiques ne sont pas réécrits.

## 0.6.6-alpha.3 — RV7 claims alignés sur RV6 — 2026-09-05

### Documenté

- Aide, README et claims F1/V3 alignés sur les preuves RV6 : Safe
  stationnaire recertifié en `exact-raf-intervals-v1` ; V3 Safe 5× non
  recertifié (repos après rafale, répétition 4) ; matrice huit scénarios
  absente ; Windows/NVIDIA inchangé.
- Aucune nouvelle campagne GPU, aucun seuil relâché, aucun JSON historique
  réécrit.

## 0.6.6-alpha.3 — RV6 recampagne exact-raf — 2026-09-05

### Mesuré

- Un build desktop unique `05c194bfb7737eca…` (sorties `5ccbb41305e90264…`)
  atteste les campagnes schéma 3, méthode `exact-raf-intervals-v1`.
- Safe stationnaire 5×20 s : pass. 5972 intervalles rAF, FPS p50 59,952,
  p95 17,60 ms, p99 17,70 ms, max 50,1 ms. Pas une matrice huit scénarios.
- V3 Safe 5× : fail. 243/243 gestes, premier geste p50 46 ms, burst p95
  18,40 ms. La répétition 4 échoue au repos après rafale (FPS p50 48,7,
  p95 33,96 ms). Les seuils Safe ne sont pas relâchés.

## 0.6.6-alpha.3 — RV5 invariant Non combustible — 2026-09-05

### Changé

- CR-05 : le preset Non combustible force une charge solide nulle et une
  pyrolyse solide nulle à l’assainissement et à la résolution. Les overrides
  contradictoires ne sont plus appliqués sous ce nom. L’inspecteur désactive
  charge et pyrolyse avec une raison accessible ; il faut passer à
  Personnalisé pour un fuel solide. La chauffe et le film liquide déposé
  restent possibles. Le preset `v1` n’est pas réinterprété.

## 0.6.6-alpha.3 — RV4 migration matière version-aware — 2026-09-05

### Changé

- CR-04 : les documents v1/v2 ignorent toute clé `material`, même valide.
  Ils migrent vers Non combustible, charge 0, humidité 0. Les matières auteur
  v3 valides sont conservées. Parse, autosave, bundle et undo/redo sont
  couverts. Le conteneur `.flame-scene` v2 et son lecteur v1 restent inchangés.

## 0.6.6-alpha.3 — RV3 agrégation défensive — 2026-09-05

### Changé

- CR-03 : les agrégateurs F1/V3 réévaluent chaque run. Cinq copies de la
  répétition 1 sont rejetées. Un `deviceLost` ou une erreur renderer échoue le
  résumé même si `outcome` dit `pass`. Un `fail` à `issues: []` reste un échec.
- Une distribution vide n’est plus convertie en zéro favorable. Les rapports
  v1/v2 restent historiques. Aucun seuil n’est relâché.

## 0.6.6-alpha.3 — RV2 intervalles rAF exacts — 2026-09-05

### Changé

- CR-02 : les campagnes F1/V3 passent au schéma 3 (`exact-raf-intervals-v1`).
  Chaque intervalle rAF réellement rendu pendant une session explicite est
  collecté dans un buffer CPU borné, hors React state et hors readback GPU.
- Un contre-exemple de 300 frames (270 × 16,7 ms + 30 × 40 ms) a un p95 exact
  de 40 ms ; l’ancienne publication HUD (dernière frame de la fenêtre) donnait
  16,7 ms. Overflow, onglet caché, changement de backend ou série incomplète
  refusent une gate exacte.
- Les rapports v2 restent des percentiles de fenêtres échantillonnées. Aucun
  seuil n’est relâché et aucun gain FPS n’est annoncé ; RV6 recertifiera.

## 0.6.6-alpha.3+macOS — fondation des niveaux de réalisme — 2026-09-04

### Changé

- Un banc Electron visible et versionné mesure les huit scénarios d’interaction
  Safe/Balanced, cinq répétitions, avec empreinte exacte du runtime et garde de
  comparabilité. Il réutilise les fenêtres du profiler sans readback par frame.
- La première campagne stationnaire 5×20 s a isolé le second raymarch d’ombre
  volumétrique comme coût dominant de Balanced. Balanced utilise maintenant
  l’ombre interne interactive ; Référence/Cinéma conservent l’ombre complète.
  Sur ce Mac/Metal, le FPS p50 passe de 38,71 à 59,95 et le frame p95 de 34,10
  à 17,60 ms, sans réduire grille, pas, pression, débruitage ou bloom Balanced.
- Le scénario volume vide Safe/Balanced passe également cinq répétitions à
  59,95 FPS p50 et 17,60 ms de frame p95. Sa préparation cible désormais
  uniquement l’action `Retirer` visible, car plusieurs panneaux montés peuvent
  projeter le même émetteur sans représenter plusieurs slots moteur.
- La campagne turbulence forte passe cinq répétitions : Safe 59,94 FPS p50 /
  18,60 ms p95 ; Balanced 33,89 FPS p50 / 34,20 ms p95. Le banc distingue
  désormais le contrat Safe interactif 55 FPS/20 ms du contrat Balanced
  `measure-only`, sans faux SLA. Les percentiles de queue restent publiés.
- F1 est fermé par une matrice machine-readable de 80 fenêtres : huit scénarios,
  Safe/Balanced, cinq runs visibles chacun. Les huit cellules Safe passent le
  budget ; Balanced est publié sans seuil implicite. La matrice refuse cellule
  absente/dupliquée et contexte ou empreinte divergents.
- V0 ajoute un transport fixe `interaction-capsule-buffer-v1` de huit capsules
  (256 octets), packées équitablement entre strokes. Le master flag interne est
  désactivé par défaut ; son activation brute seule n’alloue rien, le
  préchauffage explicite à la sélection de l’outil crée les ressources avant le
  premier geste, et disable/dispose les libèrent.
- Au jalon V0, le buffer n’était lu par aucun graphe TSL : il n’ajoutait aucun
  dispatch et ne produisait aucun effet spatial. V1 matérialise maintenant ce
  binding WebGPU ; le fallback objet entier demeure.
- V1 branche désormais une variante paresseuse du resolve qui lit les capsules
  et applique chaleur, refroidissement ou combustible VFX autour des points du
  geste. Cette variante remplace la passe normale pendant le drain au lieu
  d’ajouter un deuxième dispatch plein volume ; au repos, son coût est nul.
- Les strokes longs sont drainés par rounds de huit points, le reset les
  abandonne et `VITE_INTERACTIVE_MATERIALS=0` conserve le pont historique seul.
  L’action clavier cible le dessus des bounds plutôt que le centre solide.
- La QA Electron/Metal déclenche réellement Eau, compile le storage/resolve et
  passe sans erreur renderer ni device loss. Son état final Safe publie
  60,09 FPS ; un smoke inactif séparé passe à 59,95 FPS p50 / 17,95 ms p95
  sous l’empreinte `6fe62e1b0111e54c`.
- V2 ajoute `bounded-interaction-particle-pool-v1` : 512 quads instanciés au
  maximum dans un seul pool, 256 créations bornées par stroke, recyclage sans
  allocation, densité liée au profil et génération déterministe. Eau produit
  un jet court de gouttes cyan, Allumer des étincelles/braises et Combustible
  des gouttes ambrées. Le mesh passe à zéro instance et devient invisible à
  vide ; reset, disable et dispose couvrent tout son lifecycle.
- La QA Electron/Metal capture le jet Eau réel avec 12 gouttes annoncées dans
  le feedback, sans erreur renderer ni device loss. Elle vérifie désormais que
  la préparation est terminée avant de rendre la surface interactive.
- V3 ajoute une campagne machine-readable dédiée au VFX : repos avant, premier
  geste, rafale Allumer à 10 Hz, décroissance du pool puis repos après. Elle
  refuse un préchauffage incomplet, une recompilation, une croissance des
  allocations, un draw à vide, une erreur renderer ou une perte de device.
- La campagne Safe 5× macOS/Metal sous l’empreinte `bc7bd713f14fd140` passe :
  250/250 gestes, activation médiane 122 ms, premier geste médian 46 ms,
  59,95 FPS p50, 18,50 ms frame p95, +0,38 % contre le repos et pic borné à
  78 particules. C’est une validation locale Apple Metal, pas un SLA multi-GPU.
- Un smoke Electron visible post-V0, master flag inactif, passe le budget Safe
  à 59,95 FPS p50 / 18,45 ms p95 sous l’empreinte `3a43657413659b72`. Cette
  fenêtre courte ne remplace pas la matrice pré-V0.
- Les préparations obstacle attendent maintenant un champ collision `ready` ;
  le scénario rigide exige en plus `collisionMotionActive`, sans double écriture
  de la case Rotation automatique.
- Deux axes distincts dans l’app bar Volume3D : **Qualité** et **Réalisme**.
  Le menu Réalisme expose Visuel, Matériau et Réactif avec leur coût relatif.
- Le choix demandé reste visible même si le moteur correspondant n’existe pas
  encore ; le tier actif et le fallback sont alors signalés explicitement.
- Le document logique passe au schéma 3 : le schéma 2 sérialise toujours le
  réalisme demandé et le schéma 3 ajoute, par émetteur, preset de matière,
  overrides bornés, charge initiale et humidité. Les scènes/autosaves v1 et v2
  migrent vers une matière explicitement non combustible ; le conteneur
  `.flame-scene` reste en version 2 et conserve ses checksums SHA-256.
- À 860 px, les commandes secondaires se compactent afin de garder les deux
  dropdowns dans la barre sans chevaucher le viewport.
- Le viewport Volume3D expose une palette compacte Sélection / Allumer / Eau /
  Combustible et un popover Rayon / Intensité. `I` porte le focus à la palette,
  les flèches déplacent le focus, Échap revient à Sélection et `⌥` redonne
  temporairement le pointeur à la caméra.
- Pendant qu’un outil est actif, le clic secondaire conserve désormais la
  capture pointeur et applique directement un pan écran à la caméra. La QA
  Electron vérifie le déplacement réel de la cible, l’annulation et la
  restauration de pose ; aucun échantillon n’entre dans le state React.
- La QA Electron inspecte maintenant l’arbre d’accessibilité : toolbar et
  sliders nommés, navigation `I`/flèches/Entrée, région de statut unique et
  retour de focus après Guide ou `⌘K`. Le Guide explique aussi les outils,
  l’alternative clavier/VoiceOver et les fallbacks Matériau/Réactif.
- L’overlay viewport **Calques** devient **Scène**. **+ Flamme** reste direct ;
  le menu compact **+ Objet** rassemble GLB/GLTF, cinq primitives, la théière
  de test et l’import de dossier. Échap le referme et restitue le focus ; la
  limite existante de huit objets/émetteurs demeure inchangée.
- L’inspecteur **Sélection** distingue désormais **Matière** de **Source VFX**.
  Il propose un preset natif compact, charge et humidité essentielles, puis en
  Labo quatre coefficients avancés repliés. Le texte précise que cette
  configuration est sauvegardée mais non simulée tant que le moteur Matériau
  n’est pas disponible ; « Look rapide » reste dans son panneau global.
- Les gestes utilisent un raycast CPU explicite et un stroke v1 déterministe :
  quantification monde, espacement fixe, 64 points maximum et file contractuelle
  de huit gestes. Aucun échantillon pointeur n’entre dans le state React.
- Dans le moteur Visuel actuel, les trois actions pilotent la source VFX de
  l’objet entier avec historique logique et copy explicite. L’eau lance une
  décroissance visuelle ; le combustible augmente la source sans allumage
  automatique.
- Les anciennes commandes « Éteindre » deviennent « Couper la source » et
  l’état lifecycle devient « Décroissance », pour ne plus confondre arrêt
  d’injection et extinction causale par l’eau.
- Le picking CPU devient un module moteur `volumeInteractionOps`, séparé du
  monolithe et absent de la boucle d’animation.
- Cinq presets de matière réduite non calibrés et l’oracle CPU
  `reduced-surface-material-oracle-v1` fixent les bornes futures de chaleur,
  eau, fuel, pyrolyse, dégagement et char sans activer le moteur Matériau.

### Note

- Un shader de resolve VFX optionnel et un pool de sprites borné sont ajoutés,
  préchauffés à l’activation, sans dispatch ou readback au repos, sans nouvelle
  texture 3D et sans draw de particules à vide. Moteurs Matériau/Réactif et causalité physique
  eau/combustible restent à implémenter.
- Smoke, layout Electron, matrice performance pré-V0 et campagne V3 VFX macOS
  passés. La gate Windows/NVIDIA reste à exécuter.

## 0.6.6-alpha.3+macOS — intégration desktop et rapports persistants — 2026-08-29

### Changé

- Les derniers rapports de paroi et de campagne rigide restent visibles dans
  Labo → Solides → Mesures après la restauration du mode statique, avec un
  marquage historique explicite.
- Fenêtre Electron utilisable dès 840 px : le layout empilé devient scrollable
  sous 900 px pour le Split View macOS.
- Menus macOS pour scène, simulation, présentation et guide via un canal
  preload unidirectionnel à liste blanche ; instance unique et récupération
  bornée après disparition du renderer.
- Le smoke Electron attend désormais le runtime actif et journalise FPS,
  CPU p95, GPU compute/render p95 et goulot, sans readback additionnel.
- La requête de police distante DialKit est supprimée au build et la CSP
  Electron n'autorise que l'évaluation WebAssembly nécessaire au runtime.
- Les outils Labo et le profiler sont chargés à la demande ; Volume3D
  préchauffe scène et post-traitement avant `ready`, puis pilote l'Auto depuis
  un p95 GPU stabilisé sur au moins trois mesures. Le verrou Auto/Fixe devient
  directement actionnable dans le résumé Budget.
- Sur le build Vite macOS mesuré, le chunk initial passe de 164,83 à
  147,20 Kio gzip (-10,7 %) ; Labo et Profiler deviennent des chunks séparés.

### Note

- Aucun changement de solveur, shader, document de scène ou boucle GPU.

## 0.6.6-alpha.3+macOS — Fluide émission-first · icônes rail — 2026-08-15

### Changé

- DialKit **Fluide** ouvre Émission (densité, température, débit). Dynamique repliée. Plus de kicker « Fluide et émission ».
- Rail : Vue = œil, Fluide = vent, Rendu = étincelle (plus le cadre photo / panache / cube).

### Note

- `volume-dial-config:behavior`, `workbench:behavior`. Chrome : Fluide = émission ; icônes distinctes.

## 0.6.6-alpha.3+macOS — strip ray effectif · simu approx — 2026-08-15

### Changé

- Barre d’état : ray hybride en `effectif→demandé` (ex. `27→48`) ; simu < 100 % affichée **approx**, pas « simu ».
- Rendu Création : plus de paragraphe hybride ni note Beer–Lambert permanente. Courbe tonale : `?`. Le détail hybride reste en Labo.

### Note

- `workbench:behavior`. Chrome : strip porte D3/E4 ; Rendu plus court.

## 0.6.6-alpha.3+macOS — DialKit Rendu look-first — 2026-08-15

### Changé

- DialKit **Rendu** ouvre Feu & couleur. En Création, le dossier budget (pas / échelle / pression) n’est plus dans DialKit : curseur Fichier Look ↔ Physique + **Paliers manuels**.
- Look A/B : boutons A / B seulement. Home cadrage émetteur + domaine déjà en place (C2).

### Note

- `volume-dial-config:behavior`, `controls:check`, `workbench:behavior`. Chrome : Rendu = look ; budget ailleurs.

## 0.6.6-alpha.3+macOS — overlay caméra pilule — 2026-08-14

### Changé

- Outils caméra : pilule verre comme la navigation. A/B/C en cluster discret. La carte s’ouvre seulement pour le wizard HQ.

### Note

- `workbench:behavior`, `viewport-toolbar-model:behavior`. Chrome : A B C + follow + capture en pilule.

## 0.6.6-alpha.3+macOS — triad Look/Physique · actions calque — 2026-08-14

### Changé

- Fichier (Création) : un curseur Look ↔ Physique. Look / Physique aux extrémités. Plus de slider fidélité ni 3 presets redondants (restent en Labo).
- Calques : Allumer / Dupliquer / Retirer en icônes (libellés au survol).

### Note

- `budget-triad:behavior`, `workbench:behavior`, `multi-emitter:check`. Chrome : Fichier = triad + puces ; Calques icônes.

## 0.6.6-alpha.3+macOS — Safe ≠ profiler · Calques compact — 2026-08-14

### Changé

- Barre : profil grille **Safe** (plus « Perf »). Le bouton profiler est icon-only (P) pour lever l’ambiguïté.
- Calques : Flamme sol + GLB en tête ; Théière, dossier et primitives sous **Plus**. Budget GPU en une ligne.

### Note

- `workbench:behavior`, `multi-emitter:check`. Chrome : Safe / Équil. / Réf. / Cinéma ; Calques plus court.

## 0.6.6-alpha.3+macOS — chrome panneau + palette groupée — 2026-08-14

### Changé

- Chrome panneau : titre de catégorie seulement. Plus de kicker 3D/2D ni pastille injection. Presets scène / 2D uniquement sur Fichier / Source.
- Inspecteur Sélection sans kicker « Sélection ». Allumer reste dans Calques + inspecteur.
- Bandeau runtime du viewport masqué quand `ready` ; la pilule descend.
- Palette ⌘K : en-têtes de groupe, plus de sous-label répété.

### Note

- `workbench:behavior`, `workbench-dialogs:behavior`, `volume:check`. Chrome : Vue/Rendu sans presets ; palette groupée.

## 0.6.6-alpha.3+macOS — chrome unique undo / drawer / aide — 2026-08-14

### Changé

- Undo/redo uniquement dans la pilule viewport (plus dans la barre ni Fichier). ⌘Z et la palette restent.
- Aide premier lancement : sous la barre, à droite des Calques — plus sur la capsule / le status.
- Profiler : rangée de grille dédiée (plus hors écran). Onglet Journal ne démonte plus les sessions.
- Palette : `position: fixed` hors flux grille. Escape via `cancel` (plus `onClose`) pour ne pas se refermer sous Strict Mode. Bouton ⌘K sans label doublé. Ouvrir Perf / ⌘K ferme l’aide.
- Raccourcis `?` remontés dans la pilule. Hints Orbit/Placement retirés.

### Note

- `workbench:behavior`, `workbench-dialogs:behavior`, `responsive-layout:check`. Chrome : barre sans ↶↷ ; drawer visible ; aide hors capsule.

## 0.6.6-alpha.3+macOS — capsule navigation viewport — 2026-08-14

### Changé

- Capsule centrée en bas du viewport : Annuler / Rétablir (Volume3D), zoom 2D, cadrage Home. L’overlay haut-gauche garde bookmarks, suivi, vol libre, capture.
- Overlay **Calques** translucide à gauche (ajout / sélection / allumage). L’onglet **Sélection** reste inspecteur uniquement.

### Note

- `workbench:behavior`, `multi-emitter:check`, `surface-emitter:check`, `responsive-layout:check`. Chrome : Calques + capsule undo/home.

## 0.6.6-alpha.3+macOS — calques viewport — 2026-08-14

### Changé

- Overlay **Calques** translucide à gauche du viewport Volume3D : ajouter, sélectionner, allumer, dupliquer, retirer. Ce n’est pas une pile d’effets.
- L’onglet **Sélection** ne garde que l’inspecteur (surfaces, paramètres, timeline). Plus de liste dupliquée à droite.

### Note

- `multi-emitter:check`, `surface-emitter:check`, `workbench:behavior`. Chrome : overlay Calques + Sélection sans liste.

## 0.6.6-alpha.3+macOS — DialKit dossiers + Réinit. — 2026-08-14

### Changé

- Fluide : dossiers Dynamique / Durées / Émission. Rendu : Budget ouvert, Feu / Ombres / Post / Lumières / Projection repliés (`_collapsed`). Chaque dossier a un bouton DialKit **Réinit.**
- Le chip **Profil** reste le reset calé sur le profil grille. Les rangées Feu/Ombres/Post/Lumières et Dynamique/Durées/Émission sont retirées (doublon).

### Note

- `volume-dial-config:behavior`, `workbench:behavior`. Chrome : Fluide = 3 dossiers ; Rendu Budget ouvert.

## 0.6.6-alpha.3+macOS — sélection dans son onglet — 2026-08-14

### Changé

- L’inspecteur **Sélection** (débit, densité, look rapide) n’est plus un bandeau fixe. Il n’apparaît que dans l’onglet rail **Sélection** (ex-Émetteurs), dans le flux scrollable. Vue / Rendu / Fluide restent dégagés.

### Note

- `workbench:behavior`. Chrome : Vue sans Sélection ; onglet Sélection = inspecteur + liste.

## 0.6.6-alpha.3+macOS — rail catégories vertical — 2026-08-14

### Changé

- Catégories du panneau (2D et 3D) : rail d’icônes **vertical** à gauche, inspecteur à droite. Le titre de l’onglet actif est dans le chrome. Tooltips à droite du rail. Même scrollport `.panel-shell`.

### Note

- `workbench:behavior`, `responsive-layout:check`. Chrome : rail Vue / Rendu / Fichier.

## 0.6.6-alpha.3+macOS — onglet Vue + icônes de catégories — 2026-08-14

### Changé

- Fond (couleur / motif) et aides de scène (limites, meshes, wireframe, suivi caméra) quittent Rendu / Fichier pour un onglet **Vue**. L’ancien onglet « Scène » s’appelle **Fichier** (qualité, domaine, persistance). Même séparation en 2D.
- Pictos de catégories redessinés pour le rail icon-first (onglets inactifs sans label) : document, cadre+horizon, panache, volume+rayons, cube.

### Note

- `viewport-appearance:behavior`, `workbench:behavior`. Chrome : Créa. Vue = fond + aides ; Rendu sans fond.

## 0.6.6-alpha.3+macOS — qualité look visible en Création — 2026-08-13

### Changé

- Création retrouve les leviers qualité look : pas de raymarch (paliers 64/128/192/256 + slider), résolution interne ½ / ¾ / 1 (`renderScale`) et débruitage spatial. Le dossier DialKit `budgetRendu` n’est plus masqué ; Auto/Fixe et le post-process détaillé restent Labo.
- Défauts de pas relevés (Safe 48, Équilibré 56, Référence 64, Cinéma 80). 256 reste un opt-in manuel. Le coût interactif se règle surtout via l’échelle.

### Note

- `parameter-descriptors:behavior`, `volume-dial-config:behavior`, `budget-triad:behavior`, `workbench:behavior`. Pas un SLA FPS.

## 0.6.6-alpha.3+macOS — dialog natif palette / onboarding — 2026-08-13

### Changé

- Palette ⌘K : `<dialog showModal>` (Escape + `::backdrop` natifs). Onboarding : `<dialog show>` modeless pour ne pas piéger Espace/pause. Hook `useNativeDialog`.

### Note

- `workbench-dialogs:behavior` + `workbench:behavior`. Chrome : onboarding `dialog` open + non-modal ; palette `showModal` puis Esc ferme.

## 0.6.6-alpha.3+macOS — ViewportToolbar mince — 2026-08-13

### Changé

- Toolbar viewport : raccourcis / seed / bookmarks dans `viewportToolbarModel.ts`, wizard HQ dans `ViewportCaptureWizard`. Parse seed toujours gardé. Rollback : réassembler dans `ViewportToolbar.tsx`.

### Note

- `viewport-toolbar-model:behavior`, `workbench:behavior`, `volume-camera:behavior`, typecheck.

## 0.6.6-alpha.3+macOS — VolumeDialBridge mince — 2026-08-13

### Changé

- Config, snapshot et apply DialKit Volume extraits dans `volumeDialConfig.ts`. `VolumeDialBridge` reste un contrôleur React ; `VolumeLookExtras` a son fichier. Import public inchangé.
- Test `volume-dial-config:behavior` : filtre Création, snapshot, apply, fichier mince.

### Note

- `controls:check` / `workbench:behavior` / typecheck. Pas de changement de mapping clavier/ARIA.

## 0.6.6-alpha.3+macOS — CSS DialKit hôte scindé — 2026-08-13

### Changé

- CSS DialKit extrait dans `src/styles/dialkit-host.css`. Vendor + chrome + hôte se chargent une fois depuis `main.tsx` (plus d’import dupliqué sur les panneaux).
- Doc : [`docs/DIALKIT_HOST.md`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/DIALKIT_HOST.md). Commentaires d’invariants sur les bridges et `DialKitAccessibleSliderLayer`.
- Contrats `controls:check` / `responsive-layout:check` lisent les deux feuilles. Rollback : réinjecter dans `styles.css`.

### Note

- Typecheck, `controls:check`, `responsive-layout:check`, `validate:project` OK.
- Chrome : 3D Rendu (5 sliders = 5 ranges, `label.right=88px`, shell scroll) et 2D Fluide (13/13). Pas de changement de solveur.

## 0.6.6-alpha.3+macOS — mixin Volume encodeSimulationStep — 2026-08-13

### Changé

- **T5.3** — `encodeSimulationStep` quitte la classe `@ts-nocheck` pour `volumeSimulationStepOps` typé (`this: VolumeEngineCoreHost`). Ordre des groupes et IDs timestamp inchangés. Rollback : remettre la méthode sur la classe.

### Note

- `volume-simulation-step:behavior` + `volume:check` / typecheck après coup. Pas de changement de dispatches ni de submit.

## 0.6.6-alpha.3+macOS — Planar un submit/frame + frametime — 2026-08-13

### Changé

- Planar2D : drain `onSubmittedWorkDone` avant `device.destroy` au unmount (StrictMode / switch 2D↔3D).
- Planar2D : anneau d’uniforms 4 × 256 o + `hasDynamicOffset` pour encoder les sous-pas dans un seul `queue.submit` (`runFrame`). `step()` reste le rollback (un submit par sous-pas).
- Profilage : `frameIntervalMs` / p50 / p95 (intervalle rAF, distinct de `frameCpuMs`) publiés dans les métriques, le HUD, `getRuntimeHealth`, le snapshot et l’advisor (`display-pacing`).
- Tests : `planar-frame-submit:behavior`, contrats lifecycle/architecture, look-smoke attend des métriques non idle.

### Note

- `validate:project` et typecheck OK. Look-smoke headless balanced a publié `frameInterval*` (`deviceLost=false`) — pas une baseline FPS. `memory:estimate` Planar2D vs budget reste un drift préexistant.

## 0.6.6-alpha.3+macOS — React Doctor + audit Effect + profilage — 2026-08-13

### Changé

- React Doctor : reset Création/Labo dérivé, palette remount + `useEffectEvent`, parse seed gardé, `toSorted` profilers, alias `VolumeCameraOverlay` retiré. Score 77→84, 0 erreur.
- Effect.ts : audit — **absent**, non introduit (lifecycle GPU / séquentialité).
- Profilage look-smoke macOS/Chrome headless (pas une baseline native) : balanced ~67 Hz, GPU compute p50 5,4 ms / render 12,8 ms, 13 dispatches ; high ~10 Hz, compute 90 ms / render 234 ms, 52 dispatches, bottleneck sim-overload. `deviceLost=false`.

### Note

- `validate:project` / typecheck / workbench OK. `memory:estimate` signale un drift Planar2D vs `GPU_MEMORY_BUDGET.md` (préexistant, non modifié ici).

## 0.6.6-alpha.3+macOS — inspecteur contextuel look rapide — 2026-08-13

### Changé

- **D / B3** — l’inspecteur sélection expose look rapide (presets Doux/Netteté/Cinéma, intensité, saturation, bloom). En Création, une nouvelle sélection ouvre la catégorie Émetteurs. Rollback : revert inspector + panneau.

### Note

- Validations : typecheck, `workbench:behavior`. Smoke navigateur UI à confirmer.

## 0.6.6-alpha.3+macOS — IBL studio RoomEnvironment — 2026-08-13

### Changé

- **C** — auto-ombrage 4 taps exponentiels déjà en validation/fidélité. IBL studio : `RoomEnvironment` + `PMREMGenerator` (128 interactif / 256 sinon) sur `scene.environment`, fond utilisateur inchangé. Échec → lumières ponctuelles. Rollback : revert du bloc PMREM.

### Note

- Validations : typecheck, `volume:check`, `notices:check`. Pas de smoke navigateur IBL.

## 0.6.6-alpha.3+macOS — diagnostics en import dynamique — 2026-08-13

### Changé

- **B** — les oracles RHS / ownership / convergence ne sont plus importés statiquement par `VolumeFireEngine` (types seuls). Baseline, calibration apertures, campagne rigide et export JSON Lab se chargent via `import()` au déclenchement utilisateur. Rollback : revert viewport / Lab / imports moteur.

### Note

- Validations : typecheck, `volume:check`, `solid:check`, checks diagnostics. Pas de smoke navigateur de taille de chunk.

## 0.6.6-alpha.3+macOS — retypage mixins moteur — 2026-08-13

### Changé

- **T5.1 suite** — `volumeEmitterSceneOps`, `volumeCollisionFieldOps` et `volumeDiagnosticOps` sans `@ts-nocheck`. `this` est typé via `VolumeEngineCoreHost`. `VolumeFireEngine.ts` et le fork `FlameVolumetricLightingModel` restent sous `@ts-nocheck` (champs de classe / parité r185). Rollback : revert des mixins + `volumeEngineHost.ts`.

### Note

- Validations : typecheck. `validate:project` à la fin de la série. Pas de changement runtime moteur.

## 0.6.6-alpha.3+macOS — roadmap T5.2 props panneau — 2026-08-13

### Changé

- **T5.2** — `VolumeControlPanelProps` et les sous-types d’actions extraits dans `volumePanelProps.ts` ; `VolumeSolidsCategory` n’importe plus le shell (cycle type-only cassé). Les callbacks sont regroupés en `sceneActions` / `diagnosticActions` / `solidsActions` (`createVolumePanelActionGroups` + `useMemo` dans l’adaptateur). Le panneau aplatit encore les props pour les catégories. Rollback : revert des fichiers UI.

### Note

- Validations : `validate:project`, typecheck, build, `volume-scene-workspace:behavior`, `responsive-layout:check`. Smoke UI catégorie-par-catégorie non exécuté (`runtime-unverified`). `MANIFEST.sha256` régénéré. Pas de gate Windows/NVIDIA.

## 0.6.6-alpha.3+macOS — roadmap T5.1 retypage volumeRenderOps — 2026-08-13

### Changé

- **T5.1** — `volumeRenderOps.ts` sans `@ts-nocheck` : interface `VolumeRenderHost`, fonctions typées, `attachVolumeRenderOps` inchangé comme adaptateur. Alias `TslNode` (les génériques TSL r185 sont trop étroits pour float/vec/pass). Couvre LUT corps noir, auto-ombrage, composite transmittance/legacy.

### Note

- Validations : `validate:project`, typecheck (juge), build. Pas de smoke rendu navigateur dans cette tranche (`runtime-unverified`). Rollback : revert du fichier.

## 0.6.6-alpha.3+macOS — roadmap T4.2 tokens design — 2026-08-13

### Changé

- **T4.2** — `--font-sans` / `--font-mono` définis (fallback system-ui, pas de fichier de police) ; `:root` et les stacks hardcodés passent par ces tokens. Couleurs status HUD/dot → `--fl-ok` / `--fl-warn` / `--fl-bad`. Accent `rgba(240,177,111,…)` → `rgba(var(--fl-accent-rgb), …)`.

### Note

- Validations : `validate:project`, typecheck, build, `responsive-layout:check`. Pas de webfont, pas de gate Windows/NVIDIA.

## 0.6.6-alpha.3+macOS — roadmap T4.1 flag advanced + labels Création — 2026-08-13

### Changé

- **T4.1** — chaque descripteur Volume a un `advanced` explicite (13 contrôles simples). En Création, DialKit et sliders natifs masquent les advanced ; Labo inchangé. Labels FR seulement : « Répulsion solide », « Pas de rendu (raymarch) ». Notice hybride en phrases courtes. Rollback : `CREATION_HIDES_ADVANCED_PARAMETERS = false`.

### Note

- Validations : `validate:project`, typecheck, build, `controls:check`, `parameter-descriptors:behavior`, `responsive-layout:check`, smoke Playwright macOS/Chrome headless Créa./Labo (labels simples visibles, advanced masqués puis réaffichés). Pas de gate Windows/NVIDIA.

## 0.6.6-alpha.3+macOS — roadmap T3.1 pression/divergence r32float — 2026-08-13

### Changé

- **T3.1** — `pressureA`, `pressureB` et `divergence` passent en `r32float` (storage-capable ; `r16float` ne l’est pas en WebGPU de base). Bande passante ÷2 sur ces trois champs, filtre nearest (échantillons aux centres). Les readbacks user-triggered sont promus en layout `RGBA16F` pour le miroir CPU. Bundles inchangés (velocity/dye seulement). Rollback : `VOLUME_SCALAR_STORAGE_FORMAT = 'rgba16float'`.

### Note

- Validations : `validate:project`, typecheck, build, `pressure-convergence:behavior`, `small-cell-gpu-diagnostic:behavior`, diagnostics Playwright macOS/Chrome headless safe+balanced (convergence + RHS, `ok=true`). `memory:estimate` Volume3D mis à jour ; l’échec Planar2D « drifted » est préexistant. Pas de gate Windows/NVIDIA.

## 0.6.6-alpha.3+macOS — roadmap T2.2 confinement de vorticité — 2026-08-13

### Ajouté

- **T2.2** — confinement de vorticité Fedkiw opt-in (`vorticityConfinement`, défaut 0 = rollback) : ω = ∇×u, force = ε·h·(N×ω) appliquée après l’advection et avant la divergence ; +2 dispatches par sous-pas (confine + commit, pas de 10ᵉ volume) ; `turbulence` (bruit curl lent) et confinement (détail vif) coexistent ; miroir CPU `vorticity-confinement-fedkiw-v1` testé.

### Note

- Validations : `validate:project`, typecheck, build, smoke Playwright macOS/Chrome headless avec le contrôle activé. Pas de baseline performance ni de gate Windows/NVIDIA.

## 0.6.6-alpha.3+macOS — roadmap look/perf T0.1–T2.1 — 2026-08-13

### Ajouté / Changé

- **T0.1** — le tone LUT ne clampe plus à 1 avant l'ACES (`max(0)` seul) : les hautes lumières HDR alimentent de nouveau le bloom ;
- **T0.2** — batchs de `encodeSimulationStep` pré-alloués (plus d'allocations par sous-pas) ;
- **T0.3** — hystérésis sur l'échelle de rendu hybride (seuil + délai minimal) contre les resizes en rafale ;
- **T0.4** — diagnostics user-triggered en import dynamique + chunk `vendor-three` ;
- **T1.1** — LUT corps noir Planck→Rec.709 (`fireColorMode`, `blackbodyTemperatureK`, mix par uniform, rollback ramp) ;
- **T1.2** — fork `FlameVolumetricLightingModel` : transmittance exportée en alpha, terminaison des rayons au depth opaque, composite `scene×T + volume` (`compositeMode`, défaut transmittance après smoke navigateur, rollback legacy) ;
- **T1.3** — auto-ombrage 4 taps exponentiels pondérés par segment hors profils interactifs (1 tap conservé en `cheapVolumeSampling`) ;
- **T2.1** — advection MacCormack du dye opt-in (`advectionScheme`, défaut semi-lagrangien) : correction second ordre bornée aux 8 voisins (limiteur type Selle), scratch RGBA16F dédié (9ᵉ volume), +2 dispatches par sous-pas vérifiés en navigateur (11→13, réversible), miroir CPU `maccormack-dye-neighborhood-clamped-v1` testé.

### Note

- Validations : `validate:project`, typecheck, build, smokes Playwright macOS/Chrome headless (balanced/high). Pas de baseline performance ni de gate Windows/NVIDIA — statuts détaillés dans `project-status.json`.

## 0.6.6-alpha.3+macOS — copy 2D honnête après densify — 2026-08-13

### Changé

- Zoom 2D : plus « grille MAC inchangée » par défaut. Au focus, copy **MAC 1024² + reset honnête** ;
- badge strip `crop UV` si scale > 1 (le seuil `< 0,995` ne se déclenchait jamais) ;
- badge `reset MAC` quand la grille live dépasse 768².

### Note

- `?planarDensify=0` garde l’ancienne copy crop-only. C6 MG 3D reste hors chemin (gate Win/NVIDIA).

## 0.6.6-alpha.3+macOS — C4 densify on + C5 timestamps 2D — 2026-08-13

### Ajouté / Changé

- **C4** — `ENABLE_PLANAR_MAC_DENSIFY = true` après proto blit + smoke (y compris hard-refresh). Overlay = MAC post-rebuild. Reset honnête des champs. `?planarDensify=0` reste un rollback ;
- **C5** — capture GPU Planar2D visible (Labo / drawer) : query native + rAF, médiane ×5, export JSON. Pas `resolveTimestampsAsync` Three comme baseline.

### Note

- Densify 2D réinitialise les champs MAC. Pas un remap conservatif. Pas de claim FPS.

## 0.6.6-alpha.3+macOS — C4 proto blit display 2D — 2026-08-13

### Ajouté / Changé

- **C4 proto** — cible display 1024² stable + `copyTextureToTexture` chaque frame ; l’`ExternalTexture` n’est plus rebindée au zoom ;
- rebuild MAC : dispose-first conservé, **reset honnête** des champs (`honest-reset-v1`), pas un remap conservatif ;
- overlay / strip : résolution **post-rebuild** uniquement ;
- `ENABLE_PLANAR_MAC_DENSIFY = false` ; proto via `?planarDensify=1` ou `planar-focus:smoke --densify`.

### Note

- Pas de claim FPS. Flag production toujours off tant que smoke densify + hard-refresh manuel ne sont pas verts.

## 0.6.6-alpha.3+macOS — RCAS Perf + courbe tonale — 2026-08-13

### Ajouté / Changé

- **C2** — RCAS (accentuation) activé par défaut sur le profil Performance (`safe`) : `defaultSharpen` + `sharpen: true` ; les profils Équilibré / Référence gardent RCAS off (denoise spatial) ;
- **C3** — un slider **Courbe tonale** (0 = doux, 0,5 = ACES, 1 = contrasté) : contraste/lift post-composite, pas Beer–Lambert.

### Note

- C1 coarse occupancy était déjà branché. Densify MAC toujours off. Pas de claim FPS.

## 0.6.6-alpha.3+macOS — densité, légendes, a11y barre — 2026-08-13

### Ajouté / Changé

- **B7** — densité compact / comfortable (prefs + `data-density` + ⌘K / bouton Aa) ;
- **B8** — légende debug : raccourcis **N / X / [ ]** (plus D), masquage persisté dans le workspace ;
- **B9** — barre : `aria-keyshortcuts`, labels FR, valuetext vitesse, tooltips déjà au focus.

## 0.6.6-alpha.3+macOS — bookmarks caméra + drawer profiler — 2026-08-13

### Ajouté / Changé

- **B3** — bookmarks caméra A/B/C (toolbar) : clic vide = mémoriser, clic rempli = y aller, Shift/clic droit = écraser ; 3D = pose, 2D = crop UV ; `localStorage` ;
- **B6** — drawer Profiler : onglets Sessions / Journal ; en Création, P n’affiche plus le HUD dans le viewport.

### Note

- Bookmarks = nombres seulement, pas de scène GPU. Journal = événements CPU déjà publiés.

## 0.6.6-alpha.3+macOS — Home émetteur + look A/B — 2026-08-13

### Ajouté / Changé

- **B2** — Home cadre l’émetteur sélectionné (AABB déjà en cache) + domaine ; pas de `setFromObject` au clic si la pose est stable ;
- **B5** — Look A/B one-click en tête de Rendu : clic vide = mémoriser, clic rempli = appliquer, ↻ écrase, Δ exporte JSON ;
- slots persistés dans `localStorage` (empreintes look seulement) ; ⌘K : appliquer / mémoriser A et B.

### Note

- A/B ne capture pas de PNG (la caméra viewport le fait). Pas de readback.

## 0.6.6-alpha.3+macOS — viewport toolbar + capture HQ — 2026-08-13

### Ajouté / Changé

- **B1** — une toolbar viewport 2D/3D : home, follow, vol libre, crop +/−, MAC, capture, `?` ;
- **B4** — wizard capture HQ 3 clics (seed → pas → PNG). 2D : PNG canvas immédiat, pas de densify ;
- handle Volume : `captureHighQualityFrame(options)` ; handle 2D : `capturePng()` ;
- Labo / ⌘K gardent la capture HQ one-shot (token).

### Note

- Un rendu extra, pas un readback par frame. Densify MAC toujours off.

## 0.6.6-alpha.3+macOS — workbench produit A0–A6 — 2026-08-13

### Ajouté / Changé

- **A0** — status strip 2D : grille MAC réelle (`gridResolution`), plus `768²` en dur ;
- **A1** — bouton **60 Hz** aussi en 2D (multigrille allégée) ; vitesse uniquement en barre ;
- **A2** — catégorie Solveur 2D masquée en Création ;
- **A3** — Scène Création : budget visible, domaine/fichier repliés ;
- **A4** — Solides Création : activation + remplissage + glissement ; le reste en Labo ;
- **A5** — badges strip : `crop UV`, injection off, contour/cut-cell ;
- **A6** — onboarding 3 bulles, une fois par navigateur ;
- copy 2D honnête : zoom = crop UV, densify off.

### Note

- Spec : `docs/ROADMAP_PRODUCT.md`. Densify MAC toujours désactivée.

## 0.6.6-alpha.3+macOS — workbench UX (transport, status, caméra) — 2026-08-11

### Ajouté / Changé

- **App bar transport** : reset · pause · **vitesse** 2D/3D · **timecode** · injection ;
- **Preset 60 Hz** (Safe + look allégé + follow) en un clic (barre + Principal + ⌘K) ;
- **Status strip** : temps simu, FPS, GPU, hybrid, grille, % simu ;
- **Inspecteur sélection** : débit / densité / T° / samples + allumer ;
- **Overlay caméra** : home / follow / vol libre ;
- **Budget triad** Look↔Physique ;
- **Palette ⌘K** : vitesses, budgets, follow caméra, 60 Hz ;
- **Pastille coût GPU** heuristique (léger/moyen/lourd) ;
- Reduced-motion : damping orbit désactivé ;
- Panneaux allégés, doublons transport retirés.

### Note

- Roadmap : `docs/ROADMAP_UX_RENDER.md`. Recharger la page.

## 0.6.6-alpha.3+macOS — caméra 4K, ZQSD/WASD, fidélité simu — 2026-08-11

### Ajouté

- **Cadrage Volume3D** : cible basse (base de flamme visible) adaptée 16:9 / 4K ;
- **Navigation clavier** : ZQSD (AZERTY) / WASD (QWERTY), E/Espace haut, C/Ctrl bas,
  Shift boost, **V** vol libre (orbit truck sinon) ;
- **Slider Fidélité simulation** (`simulationQuality` 25–100 %) : approxime pression /
  sous-pas pour libérer du GPU au raymarch ; protège un peu le look sous charge render ;
- **Presets budget** Look d’abord / Équilibré / Physique d’abord ;
- **Caméra suit l’émetteur** (opt-in) : pivot orbit adouci, offset souris conservé.

### Note

- Ce n’est pas une validation physique. Remonter à 100 % pour le budget fluide complet.
- Clic dans le viewport avant les touches (évite les champs de formulaire).

## 0.6.6-alpha.3+macOS — profiler WebGPU v2 (précision) — 2026-08-11

### Ajouté

- **Capture GPU passes v2** (`three-r185-compute-group-capture-v2`) : parts
  relatives, ms/dispatch, goulot, résidu frame, part sous-pas / compute frame,
  contexte (grille, pression, hybrid, ray/scale, adaptateur) ;
- **Médiane ×3** (plafond 5) : sous-pas indépendants agrégés, spread max−min ;
- id timestamp **occupancy** dédié (`9_100_006`, plus de réutilisation du batch
  `simulation`) ;
- HUD : barres de part, boutons single/médiane, export JSON local ;
- `volumeEngineConstants.ts` : constantes partagées pour les modules `engine/*`
  (évite les `ReferenceError` post-modularisation).

### Corrigé

- imports manquants dans les ops extraits (`tryInvertMatrix4`, `VOLUMETRIC_LAYER`,
  `SURFACE_SAMPLE_SEED`, `FLAME_LAB_VERSION`, …) — runtime Volume3D cassé avant
  ce correctif.

### Note

- Toujours user-triggered ; aucun readback par frame. Attribution split-submit,
  pas une baseline FPS.
- Smoke Chrome macOS Metal 2026-08-11 : ready ~60 FPS, timestamps active, capture
  single + médiane ×3 OK — voir
  `validation-artifacts/CHROME_GPU_PASS_PROFILER_V2_2026-08-11.json`.

## 0.6.6-alpha.3+macOS — empty-space sample + metrics cache + hybrid v2 — 2026-08-06

### Changé

- **Raymarch** : sample densité d’abord ; warp vitesse + snoise **uniquement** si
  densité > seuil (majorité des steps = air → moins de GPU render) ;
- **Métriques CPU** : `getEmitterSceneInfo({ metrics: true })` réutilise le
  snapshot structurel (pas de `setFromObject`/clone toutes les 500 ms) ;
- **Hybrid v2** : charge d’émission (samples/slots) influence `gpu-compute` ;
  denoise un peu renforcé si throttle ray + denoise UI on ;
- skip fill curl si turbulence ≈ 0 et dirty ;
- HUD : barre de rétention qualité hybrid.

### Note

- Recharger la page. Plus de plume en l’air = plus d’économie de sample.

## 0.6.6-alpha.3+macOS — hybrid CPU/GPU budget — 2026-08-06

### Ajouté

- **Contrôleur hybride** `flame-lab-hybrid-budget-v1` : le CPU classifie le
  bottleneck (gpu-render / gpu-compute / cpu-sim / overload) via timestamps +
  timings frame, puis assouplit **ray steps, itérations pression (pair),
  renderScale, max sous-pas** sans muter les contrôles UI ;
- métriques `hybridMode`, `hybridQualityRetention`, `effectivePressureIterations`,
  `effectiveRenderScale`, `maxSubstepsBudget`, flags adaptatifs ;
- HUD : ligne **Hybrid CPU/GPU** + pression `effectif→demandé` ;
- overlap frame : lumières/émissifs CPU **après** les `compute` (queue GPU en
  vol) et **avant** le submit render ;
- skip polish mesh émetteur si sélection/émissif inchangés.

### Note

- Recharger la page. Sous charge, le panneau Rendu affiche le budget hybride ;
  `getPerformanceSnapshot().hybridMode` pour les agents.

## 0.6.6-alpha.3+macOS — blue-noise dither + adaptive ray throttle — 2026-08-06

### Ajouté

- **Blue-noise 64²** pour le départ de rayon (`offsetNode`) : tile best-candidate
  + rank-normalize, scroll temporel Cranley–Patterson ; moins de banding qu’IGN seul ;
- **Throttle ray adaptatif** sous charge (GPU render / overload) : pas effectifs
  ~70 % du curseur (plancher 8), sans muter `controls.raySteps` ; métriques
  `effectiveRaySteps` / `adaptiveRayActive` + HUD « Ray · throttle ».

### Changé

- Panneau Rendu : note blue-noise + indicateur throttle ;
- tests `blue-noise:behavior` dans `validate:static`.

### Note

- Recharger la page. Sous charge, le HUD affiche `effectif→demandé` ; le slider
  reste la cible look, le moteur réduit temporairement le coût.

## 0.6.6-alpha.3+macOS — perf advisor, debug v3, SOTA, early-out — 2026-08-06

### Ajouté

- **Conseiller de performance** `flame-lab-performance-advice-v1` : classifie le
  bottleneck (GPU render / compute / CPU sim / surcharge) + leviers ordonnés ;
- HUD : chip bottleneck, bloc conseils, compteurs **émission frame**
  (`emittedSampleWork`, slots, resolve) ;
- `getRuntimeHealth` **v3** et `getPerformanceSnapshot` **v2** embarquent `advice` ;
- doc **état de l’art** [`docs/STATE_OF_THE_ART_VOLUME_FIRE.md`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/STATE_OF_THE_ART_VOLUME_FIRE.md)
  (fluide GPU, raymarch, Houdini look, sparse, neural, roadmap optim).

### Changé

- Raymarch : **early-out** scatter / émissif si densité (quasi) nulle — saute
  taps d’ombre et ramps sur l’air (majorité des steps) ;
- OBSERVABILITY / PERFORMANCE_BUDGETS / ROADMAP alignés.

### Note

- Recharger la page. Console :
  `window.__FLAME_LAB_TEST_API__.getRuntimeHealth().advice`  
  ou étendre le HUD FPS. L’advice est heuristique, pas un SLA.

## 0.6.6-alpha.3+macOS — accordion UI, teapot emit, anti-grain — 2026-08-06

### Corrigé

- **théière sans flamme** : le pass `resolve` (seed volumétrique par slot) ne
  tournait que si des samples de surface étaient dispatchés — un mesh sans
  hits atomiques restait mort. Resolve s’exécute dès qu’un émetteur est actif ;
- **seed slot** : ellipsoïde biaisé vers la base + disque bas (plus seulement un
  disque plat au centre) ; théière créée avec débit/température/samples boostés.

### Changé

- **UI** : sous-sections accordéon + puces **Réinit.** par groupe (qualité,
  domaine, fluide, rendu, solides, timeline, émetteur, Planar obstacle/labo) ;
  onglet Rendu en sections natives (ray / feu / ombre / post / lumières) ;
- **anti-grain** (pratiques type Houdini / Unity raymarch) :
  dither ray spatio-temporel renforcé, bruit de densité par pas atténué,
  plus de pas + denoise soft sur Équilibré / Référence / Cinéma
  (32 / 36 / 42 steps, scale rendu plus haut).

### Note

- Recharger la page. Ajouter **+ Théière** (ou remplacer la flamme sol) :
  allumer si besoin. Pour un rendu plus lisse : profil **Équilibré** ou
  **Cinéma**, ou monter pas de ray + activer le débruitage volume.

## 0.6.6-alpha.3+macOS — panel chrome, look restraint, perf modes — 2026-08-05

### Corrigé

- **Pause / Vider** : plus de `position: sticky` qui recouvrait les menus —
  panneau en **chrome fixe + zone scroll** (Volume3D et Planar2D).

### Changé

- **3D moins cramé** : fireIntensity / exposure / bloom / lumières / inject slot
  et composite baissés ; panache lisible sans plaque blanche ;
- **émetteurs style pro** : graphite mat, **pas d’orange** ; sélection = teinte
  légèrement plus claire (pas d’émissif néon) ;
- **2D moins curly** : vorticity défaut **7,5** (Torche/Déflecteur ~11–12) ;
- **modes perf / look** renommés : Performance · 60 Hz / Équilibré · qualité /
  Référence / Cinéma · max — look d’abord, physique secondaire sur Performance.

### Note

- Recharger la page. Monter l’exposition ou le bloom dans Rendu si besoin.

## 0.6.6-alpha.3+macOS — fix flamme invisible + Solides DialKit + accès 2D — 2026-08-05

### Corrigé

- **flamme 3D invisible** (seul disque émissif) :
  - seed volumétrique par **slot d’émetteur** dans `resolve-surface-emission`
    (disque + colonne courte sous l’AABB, activity/radius déjà publiés) ;
  - ray Safe **28**, composite volume ×0,65, boost émissif de nappe ;
  - sync uniforms juste avant dispatch d’émission ;
- **menu Solides** : DialKit retiré (sliders flottants en double) ;
- **accès Planar 2D** : bascule bas-gauche du viewport (plus sous le HUD FPS)
  + switch **Planar 2D / Volume 3D** dans le panneau.

### Note

- Recharger la page (hard refresh). Flamme sol doit monter en panache.

## 0.6.6-alpha.3+macOS — look polish Safe + Planar — 2026-08-05

### Changé

**Volume3D Safe (look, sans annuler les gros wins perf)**  
- ray **12** · scale **0,58** ; **bloom soft** on (denoise off, ombres off, cheap sampling) ;  
- palette plus chaude, fireIntensity/exposure/saturation, point light ;  
- flamme sol un peu plus dense/chaude ; caméra cadré bas (ground-flame) ;  
- fond studio `#050508`, sol plus charbon.

**Planar2D**  
- défauts plus lumineux (fuel/temp/brightness/exposure) ; presets Bougie/Torche/Déflecteur ;  
- clear/fond studio, DPR ≤ 1,75, teinte warm sur le blit 512² ;  
- vignette CSS légère sur le canvas.

### Note

- Ombres + cheap sampling restent le levier perf ; le look revient surtout via
  bloom soft, ray/scale et grade. Reload pour les défauts boot.

## 0.6.6-alpha.3+macOS — interactive perf closeout — 2026-08-05

### Ajouté

- HUD / snapshot : ligne **budget profil** (ombres, cheap sampling, denoise,
  bloom, dpr) ; `getPerformanceSnapshot().qualityProfile` ;
- panneau Qualité : rappel des défauts profil (ray/scale/ombres/sampling) ;
- artefacts : `validation-artifacts/macos-m4-interactive-perf-20260805/SUMMARY.md`
  + `validation-artifacts/LATEST_MACOS_INTERACTIVE_PERF.json`.

### Note

- Tranche profilage interactive **close** localement (plateau GPU render) ;
  pas de SLA multi-GPU.

## 0.6.6-alpha.3+macOS — Safe cheap volume sampling — 2026-08-05

### Changé

- profil : `cheapVolumeSampling` (Safe **true**, validation/fidélité false) ;
- raymarch Safe : **pas de snoise**, **pas de warp vélocité**, 1 tap in-scatter
  (au lieu de 2), transmission Beer simplifiée (sans powder/multi-scatter mix) ;
- Safe ray/scale : **10 · 0,50** (après sample shadows-off encore ~19 ms render) ;
- Balanced/Reference inchangés pour le look de validation.

### Mesure locale Metal (observation, pas SLA)

| | FPS | GPU render p95 |
|---|---:|---:|
| session start | ~55 | ~46 ms |
| + shadows off | ~60 | ~19 ms |
| + cheap + ray10/scale0.5 | ~60 | ~21 ms (plateau) |

Compile-time branch matériau ; artefacts sous
`validation-artifacts/macos-m4-interactive-perf-20260805/`.

## 0.6.6-alpha.3+macOS — Safe shadows off (GPU render) — 2026-08-05

### Changé

- profil qualité : `shadowsEnabled` (Safe **false**, Balanced/fidélité true) ;
- Safe interactif : pas de shadow map, caster volumétrique invisible, sol
  `MeshBasic` (pas de lit standard + receiveShadow) ;
- cible : le second raymarch d’ombre dominait le budget GPU render local.

### Mesure locale Metal (observation, pas SLA)

| | FPS | GPU compute p95 | GPU render p95 |
|---|---:|---:|---:|
| avant cuts | ~55 | ~15 ms | ~46 ms |
| ray/scale/bloom | ~60 | ~10 ms | ~28 ms |
| **+ shadows off** | ~60 | ~9 ms | **~19 ms** |

Artefacts : `validation-artifacts/macos-m4-interactive-perf-20260805/`.
Balanced/Reference conservent les ombres pour le look de validation.

## 0.6.6-alpha.3+macOS — emission resolve skip + Safe GPU render cut — 2026-08-05

### Changé

- `encodeSimulationStep` : **skip `resolveEmissionPass`** si aucun sample n’a
  écrit d’atomics ce sous-pas (évite un full-volume compute inutile) ;
- Safe : `raySteps` **12**, `renderScale` **0,55**, samples surface **2048**,
  **bloom off**, denoise off (déjà) ;
- flamme sol : ne force plus un plancher 2048 au-dessus du budget profil.

### Mesure (observation locale Metal, pas SLA)

| | FPS | GPU compute p95 | GPU render p95 |
|---|---:|---:|---:|
| avant cut | ~55 | ~15 ms | ~46 ms |
| après ray12 / scale0.55 / bloom off | ~60 | ~10 ms | ~28 ms |

Artefacts : `validation-artifacts/macos-m4-interactive-perf-20260805/`.

## 0.6.6-alpha.3+macOS — Safe post/shadow/DPR budget — 2026-08-05

### Changé

- profil qualité : `defaultDenoise` / `defaultBloom` / `maxPixelRatio` / `shadowMapSize` ;
- Safe interactif : **denoise off**, bloom on, DPR ≤ 1,5, ombre spot **512²** ;
- Balanced/fidelity : denoise on, DPR ≤ 2, ombre 1024² ;
- `controlsForQuality` applique denoise/bloom + budget d’échantillons du profil ;
- sous-pas max par frame **4** (surplus → `droppedSimulationSeconds`) ;
- Planar2D : DPR plafonné à 1,5.

### Note

- Toujours des leviers structurels, pas une baseline FPS mesurée multi-GPU.
  Réactiver le denoise dans le panneau Rendu si l’aspect lisse manque.

## 0.6.6-alpha.3+macOS — interactive Safe headroom + CPU frame path — 2026-08-05

### Corrigé

- boot Volume3D : les contrôles initiaux passent par `controlsForQuality` pour le
  profil actif (Safe n’héritait plus des knobs « lourds » du DEFAULT).

### Changé

- profil Safe interactif : `raySteps` 16, `renderScale` 0,65, pression 2 ;
- DEFAULT : `simulationSpeed` 1.0, knobs ray/pression/scale alignés Safe ;
- frame path : skip `setFromObject` si `matrixWorld` inchangé ; ne plus appeler
  `updateAllEmitterUniforms` à chaque `applyControls` pendant la boucle ;
- résolution timestamp GPU à 250 ms (toujours hors chemin critique).

### Note

- wins structurels / défauts — **pas** une baseline FPS mesurée multi-GPU ;
  lire le HUD local avant de pousser plus loin (denoise, dispatches, Planar).

## 0.6.6-alpha.3+macOS — HUD FPS + profiling tools — 2026-08-05

### Ajouté

- HUD viewport collapsible (FPS, CPU frame, GPU compute, statut stable/limite/surcharge) ;
- jauge de budget frame 60 Hz + détail p50/p95 sim/render et timestamps GPU ;
- `getPerformanceSnapshot` / `downloadPerformanceSnapshot` (méthode
  `flame-lab-performance-snapshot-v1`, sans readback GPU) ;
- `getRuntimeHealth` v2 enrichi (frameCpu, sim/render p95, gpu ms, dispatches,
  raySteps, grid, samples) ;
- agent debug metrics : CPU/GPU courant + p50 en plus des p95.

### Note

- Outils de mesure pour la passe profilage interactive ; pas encore de win
  d’optimisation code ni de claim multi-GPU / 60 Hz.

## 0.6.6-alpha.3+macOS — DialKit menus + flame visibility — 2026-08-05

### Corrigé

- **flamme Volume3D invisible** : `advanceEmitterLifecycle` / `beginIgnition` lisaient
  `state` alors que le moteur stocke `lifecycle` → enveloppe forcée à 0 chaque frame ;
  mapping `lifecycle` ↔ `state` via `getEmitterLifecycleRuntime` / `applyEmitterLifecycleRuntime`.

### Changé

- **scène 3D par défaut** : plus de théière ; **flamme au sol** (`ground-flame`, disque
  d’émission horizontal, normales +Y) allumée dès le démarrage ; théière en option UI ;
- menus Volume3D / Planar2D en catégories + DialKit ; boutons compacts avec icônes ;
- Planar2D : grille **512×512** ; profils Safe/Balanced plus lisibles en volume.

### Note

- Toolcraft non retenu : DialKit colle mieux à un panneau de paramètres de simulation.

## 0.6.6-alpha.3+macOS — ownership CSR UI + GPU parity diagnostic — 2026-08-05

### Ajouté

- diagnostic `clamp-one-ring-csr-ownership-gpu-divergence-parity-v2` :
  three-way CPU + finalize ownership GPU → readback divergence vs miroir CSR inversé ;
- UI « Valider ownership CSR » / export JSON ; API
  `runSmallCellOwnershipCsrDiagnostic` + `__FLAME_LAB_OWNERSHIP_CSR_RESULT__` ;
- heuristique `provesTslParity` (L1 rel. ≤ 5e-3, non certification multi-GPU) ;
- restore des uniforms après le diagnostic (ne change pas le mode runtime).

## 0.6.6-alpha.3+macOS — ownership CSR TSL opt-in — 2026-08-05

### Ajouté

- mode solver opt-in `redistribute-rhs-ownership` (clamp reste le défaut) ;
- layout GPU `csr-recipient-gather-offsets-sources-weights-v1` : CSR inversé
  (offsets / sources / weights / mask) rebuild à la révision collision uniquement ;
- gather ownership dans `volume/divergence-finalize` (TSL + `Loop` storage) ;
- fallback clamp si collision non prête, plan impossible ou budget membership ;
- export `exportInvertedOwnershipGatherCsr` + parité scatter/gather CPU ;
- UI sélecteur + docs ; **pas** de WSR scalaire ni multi-émetteurs rigides.

## 0.6.6-alpha.3+macOS — ownership CSR RHS (CPU) + soak timeout — 2026-08-04

### Ajouté

- `csr-ownership-weighted-pressure-rhs-gather-v1` : scatter RHS extensif sur plan
  CSR ownership (CPU) + export buffers pour futur GPU ;
- diagnostic `clamp-one-ring-csr-ownership-extensive-rhs-v1` /
  `runSmallCellOwnershipCsrDiagnostic` (user-triggered, fluid-resampled) ;
- `npm run small-cell-ownership:behavior` ;
- soak : timeout `waitForSimulationAdvance` plus généreux (charge headless) ;
- **pas** d’activation runtime : clamp défaut, one-ring seul opt-in solver.

## 0.6.6-alpha.3+macOS — faisabilité CSR voisinages GPU — 2026-08-04

### Ajouté

- `createNeighborhoodPlanGpuFeasibility()` + champ `gpuPrebuildFeasibility` dans
  l’oracle petites cellules (layout CSR, budget mémoire, vs one-ring, rebuild
  on collision revision only) ;
- pas de WSR GPU runtime ; clamp + gather one-ring inchangés ;
- Windows/NVIDIA **différé** (handoff prêt, pas d’exécution PC requise).

## 0.6.6-alpha.3+macOS — handoff Windows/NVIDIA + soak 10 min — 2026-08-04

### Ajouté

- [`docs/WINDOWS_NVIDIA_GATE_HANDOFF.md`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/WINDOWS_NVIDIA_GATE_HANDOFF.md) :
  quoi lancer sur le PC, quoi zipper, **Electron hors gate** ;
- `npm run windows-nvidia:pack` → `MANIFEST.windows-nvidia.json` (refuse Apple/Metal
  comme preuve NVIDIA) ;
- soak mur 10 min Balanced lite (artefacts locaux Mac, pas claim Win).

## 0.6.6-alpha.3+macOS — test distant Win/NVIDIA + health page/adapter — 2026-08-04

### Ajouté

- Runbook : tester WebGPU **Windows/NVIDIA** via Tailscale (GPU = client navigateur ;
  `http://100.x` non secure → WebGPU souvent bloqué ; HTTPS Serve ou preview local PC) ;
- `npm run preview:lan` (`0.0.0.0:4180`) pour servir depuis le Mac vers le tailnet ;
- `getRuntimeHealth()` : `page.secureContext` / `webgpu` / `insecureRemoteHost`,
  `adapter.*`, `hints[]` pour diagnostiquer un client distant en une ligne.

## 0.6.6-alpha.3+macOS — soak lite + runtime health — 2026-08-04

### Ajouté

- Mode soak : `--matrix soak --repeats N [--minutes M]` + `SOAK_REPORT.json/.md` ;
- script `npm run rigid-motion-campaign:soak` (Safe/lite par défaut via flags) ;
- API `getRuntimeHealth()` (probe léger, no readback) entre campagnes ;
- smoke soak Safe+lite ×3 : `validation-artifacts/macos-m4-soak-safe-lite-20260804`
  (9/9, worst=conditional-go sur divergence r3, deviceLost=false, pic GPU r2 puis récupération).

## 0.6.6-alpha.3+macOS — WSR fluide + agent debug v2 — 2026-08-04

### Ajouté / corrigé

- `runSmallCellConservationStudy({ grid: 'fluid-resampled' })` : pack RGBA8 après
  resample linéaire collision→fluide (`packRuntimeGeometryToSharedFaceRgba8`) ;
- tri-compare v2 : oracle fluide **non vacuous** + baseline collision ;
  smoke `macos-m4-small-cell-tri-compare-20260804d` (Balanced GPU=oracle=495) ;
- agent debug snapshot **v2** : `lastDiagnostics` (study/RHS/pressure), grilles
  collision, fallbacks aperture, hints actionnables ;
- status opérationnel reste `ready` pendant RHS/study (ne casse plus `waitUntilReady`).

## 0.6.6-alpha.3+macOS — tri-compare clamp / gather / oracle WSR — 2026-08-04

### Ajouté

- Runner `npm run small-cell-tri-compare:browser` : même cadre collision statique,
  compare **GPU clamp**, **GPU one-ring gather**, **oracle CPU WSR** ;
- rapport honesty : champs/méthodes distincts ; pas de claim parité GPU↔WSR ;
- finding structurel initial : oracle collision vacuous vs GPU fluide (corrigé
  ensuite par `fluid-resampled`) ;
- conservation GPU ~4e-6, miroir one-ring ~1e-5…1e-4 ; pas de claim Windows/NVIDIA.

## 0.6.6-alpha.3+macOS — coûts dispatch/readback diagnostics — 2026-08-04

### Ajouté / corrigé

- Timings fins dans pressure + RHS : seed, save/restore, readback, comptes de
  dispatches Jacobi / raw+finalize, Δ path redis vs clamp ;
- `npm run volume-diagnostics:cost` → `COST_ANALYSIS.json` + `.md` ;
- Fix phase status : messages opérationnels du moteur restent `ready` (le
  rebuild aperture ne casse plus `waitUntilReady`) ;
- Smoke Safe/Balanced/Reference SDF :
  `validation-artifacts/macos-m4-volume-diagnostics-cost-20260804c` ;
- Honesty : wall-clock CPU uniquement (pas timestamp GPU) ; dual-path diagnostic
  ≠ coût production single-mode ; redistribute n’ajoute pas un 3ᵉ dispatch.

## 0.6.6-alpha.3+macOS — matrice diagnostics quality×aperture — 2026-08-04

### Ajouté / corrigé

- API `setFaceApertureMode()` (engine rebuild forcé, pas d’attente metrics React) ;
- runner `volume-diagnostics:browser` matrice v2 : `--qualities` × `--apertures` ;
- fixture **impulse pure-write** seule (RHS operator-consistent) ; le boost post-raw
  est retiré du chemin diagnostic (il stagnait le résidu Jacobi) ;
- smoke macOS 12 cellules Safe/Balanced/Reference ×
  sdf / geometric-supersampled / geometric-contour / geometric-cutcell :
  `validation-artifacts/macos-m4-volume-diagnostics-matrix-20260804b` ;
- honesty : contour et cutcell **fallback SDF** sur la théière par défaut ;
  supersampled reste actif ; consR/mirror ~1e-6 ; réduction résidu ~1–2 % sur
  le sweep 2…16 (fixture agressive, pas un claim de convergence production) ;
- pas de claim Windows/NVIDIA ; pas de multi-émetteurs rigides.

## 0.6.6-alpha.3+macOS — diagnostics volume WebGPU (pressure + RHS) — 2026-08-04

### Ajouté

- API `prepareCollisionDiagnostics()` : collisions **statiques**, rebuild forcé,
  **warmup en temps simulé**, allumage émetteurs, pause avant mesure ;
- `seedUnprojectedVelocityForDiagnostics()` + fixture manufactured :
  `volume/diagnostic-velocity-impulse` (pure-write) ; boost raw RHS conservé
  comme utilitaire d’urgence, hors chemin diagnostic par défaut ;
- **écriture pure** (pas de sample+store sur la même Storage3DTexture) : le RMW
  TSL générait un WGSL invalide (`nodeUniform0_sampler` manquant) et laissait
  le RHS brut à zéro ;
- runner `npm run volume-diagnostics:browser` : sweep Jacobi + dual-mode RHS +
  smoke `rebuildCollisionForRigidReference` ; échoue si le RHS reste trivial ;
- **Rigid cache/rebuild** : `getCollisionCacheStatus()`,
  `rebuildCollisionForRigidReference()`, signature `rigid-ref-scale:` (ignore
  translation/rotation en selected-rigid) ;
- readbacks **user-triggered uniquement** ; pas de claim Windows/NVIDIA ;
- toujours **un seul** émetteur selected-rigid (pas multi-solides).

## 0.6.6-alpha.3+macOS — baseline locale + rôles qualité + tracking diag — 2026-08-04

### Décision produit

- **Safe** = profil **interactif** (défaut session, ~60 Hz, smoke agent) ;
- **Balanced** = profil **validation** paroi (seuils Metal calibrés) ;
- Reference/High = **fidélité** non interactive.

### Ajouté

- `VOLUME_INTERACTIVE_QUALITY` / `VOLUME_VALIDATION_QUALITY` + `role` / `roleHint` ;
- baseline : `npm run rigid-motion-campaign:baseline` → `BASELINE.json` + pointeur
  `validation-artifacts/LATEST_MACOS_BASELINE.json` ;
- diagnostic tracking offline : `analyzeRigidMotionCampaignTracking` +
  `npm run rigid-motion-campaign:tracking` (hypothèse bruit combined Safe).

## 0.6.6-alpha.3+macOS — seuils Safe + lite v2 + UI campagne — 2026-08-04

### Ajouté / changé

- seuils **quality-aware Safe** `quality-aware-safe-perf-headroom-macos-metal-v1`
  (track 1,1 · div 4 · pen 0,15) quand defaults Balanced + grille Safe ;
- profil lite **v2** `campaign-lite-safe-render-pressure-v2` : Jacobi **6**,
  émission off, dispatches estimés `jacobi+7` par sous-pas ;
- snapshots runtime campagne : `substeps`, `dispatches`, `pressureIterations` ;
- UI campagne : sélecteur **Profil runtime** + carte outcome/qualité/seuils/GPU.

## 0.6.6-alpha.3+macOS — smoke Safe + env GPU + runner session unique — 2026-08-04

### Ajouté

- API `setQuality(quality)` + `getEnvironmentSnapshot()` (`flame-lab-environment-snapshot-v1`)
  avec adapter WebGPU (vendor/architecture/device) et profil grille ;
- `GpuCapabilitySnapshot` enrichi : `adapterVendor` / `adapterArchitecture` / …
- runner : **session Chrome unique** par matrice (défaut) ; `--isolate-browser` en secours ;
- défaut runner `--quality safe` (perf smoke agent) ; query `?quality=safe` au boot ;
- constante `RIGID_MOTION_CAMPAIGN_PERF_SMOKE_QUALITY = 'safe'`.

### Piste macOS (sans claim Windows/NVIDIA)

- smoke agent recommandé : Safe + lite + shared session ;
- gate multi-plateforme Windows/NVIDIA reste **non exécutée** et hors scope machine locale.

## 0.6.6-alpha.3+macOS — campaign-lite + debug agent — 2026-08-04

### Ajouté

- profil runtime campagne `lite` (défaut) `campaign-lite-safe-render-v1` :
  gate paroi + plafonds rendu Safe (ray/post) pour smoke navigateur ;
- profil `gate` `campaign-gate-wall-profile-v1` si l’on veut conserver ray/denoise ;
- API navigateur `apiVersion: 10` : `dumpDebugSnapshot` / `downloadDebugSnapshot`
  (`flame-lab-agent-debug-snapshot-v1`, hints + nextActions sans readback GPU) ;
- runner `scripts/run-rigid-motion-campaign-browser.mjs --profile lite|gate`
  écrit `agent-debug.json` + snapshots par preset ;
- analyse `npm run rigid-motion-campaign:analyze -- <dir>` → `agent-analysis.json`
  (GO + perf + actions agent).

### Ajusté (tranche précédente, rappel)

- campagne : Jacobi plafonné pour le gate ; bloom off pendant la campagne.

## 0.6.6-alpha.3+macOS — perf campagne légère — 2026-08-04

### Mesure

- smoke Balanced campaign : GPU compute ~39 ms, FPS ~16–25, dropped sim élevé
  avec Jacobi forcé à 12.

### Ajusté

- campagne : Jacobi `max(8, profil)` au lieu de 12 ; bloom off pendant la campagne ;
- boucle frame : plus de double `updateEmitterSpatialMetadata` quand la sim avance
  (AABB/uniforms déjà faits dans `updateTemporalUniforms` par sous-pas).

## 0.6.6-alpha.3+macOS — seuils campagne calibrés — 2026-08-04

### Ajouté / changé

- recommandation campagne `calibrated-relative-wall-thresholds-macos-metal-v1`
  (baseline `macos-m4-smoke-wallfix-20260804-033933`) ;
- défauts : pénétration 0,12 · divergence L∞ 3 · suivi 0,25 · fumée 0,01 ;
- suivi de vitesse : p95 uniquement sur échantillons au-dessus de
  `max(0,15 ; 20 % × pic de trajectoire)` ;
- `provisional-relative-wall-thresholds-v1` conservé comme identifiant legacy.

## 0.6.6-alpha.3+macOS — environnement local + durcissement invert — 2026-08-04

### Environnement

- `package-lock.json` généré sur macOS Apple Silicon (npm 12) ;
- `npm install`, `npm run typecheck` et `npx vite build` exécutés avec succès ;
- runbook macOS de campagne rigide : [`docs/RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/RUNBOOK_MACOS_RIGID_MOTION_CAMPAIGN.md) ;
- dossier d’archivage `validation-artifacts/` + script `scripts/summarize-rigid-motion-artifacts.mjs`.

### Ajouté

- autorun query `?flameRigidCampaign=<preset>&quality=…&autoDownload=1` ;
- API navigateur `runRigidMotionCampaignSmokeMatrix` et `downloadEnvironmentSnapshot` ;
- agrégat matrice `scripted-relative-wall-trajectory-campaign-matrix-v1` (`__FLAME_LAB_RIGID_MOTION_CAMPAIGN_MATRIX_RESULT__`).

### Corrigé

- typage React 19 de `useImperativeHandle` et paramètres implicites dans `VolumeFireViewport` ;
- inversion de matrice monde collision via `tryInvertMatrix4` (déterminant + finitude) pour la pose de référence, la pose courante et les métadonnées d’émetteur ;
- Planar2D `inject_mac` : identifiant WGSL réservé `target` → `injectVelocity` (Safari/Metal strict) ;
- Volume3D TSL : `setLayout` sur les `Fn` de rendu volume qui retournent une valeur (sauf `castShadowNode`, layout vide cassait `v_positionWorld`) ;
- teardown StrictMode : arrêt de la boucle d’animation avant dispose, attente courte des timestamp queries avant `GPUDevice.destroy` ;
- favicon data-URI pour supprimer le 404 ;
- script navigateur `scripts/run-rigid-motion-campaign-browser.mjs` (`--matrix smoke`) pour automatiser Chrome/Playwright.

### Corrigé (campagne / motion)

- merge des options de campagne : le preset demandé (API) ne reprend plus les amplitudes du preset UI (`combined` polluait `translation-slow` avec 60° de rotation) ;
- `autoRotate` : la rotation automatique 0,25 rad/s respecte `autoRotateEmitter` et est bloquée pendant une trajectoire scriptée (sinon elle écrasait la pose et faussait pénétration / suivi) ;
- diagnostic de pénétration relative : seuil adaptatif `max(1e-3, 5 % × ||u_wall||)` pour ne pas compter le bruit Jacobi comme pénétration ;
- VolumeNodeMaterial : retrait de `setLayout` sur `scatteringNode` / `scatteringEmissiveNode` (WGSL `object.nodeUniform1` manquant, device empoisonné entre campagnes) ;
- uncaptured WebGPU non fatals : avertissement sans `phase=error` permanent (device loss reste fatal) ;
- paroi mobile : cadre relatif renforcé (`smoothstep` contact), vitesses analytiques en trajectoire scriptée, campagne avec Jacobi ≥ 12 et slip relatif 0,25.

### Limites

- exécution WebGPU campagne et artefacts archivés encore à produire manuellement dans Chrome ;
- la baseline Windows 11 / NVIDIA reste distincte de la smoke macOS Metal.

## 0.6.6-alpha.3 — campagne scriptée de mouvement rigide — 2026-08-03

### Ajouté

- trajectoire déterministe `smooth-out-and-back-rigid-trajectory-v1`, indexée par le temps simulé ;
- cinq préréglages : translation lente/rapide, rotation lente/rapide et mouvement combiné ;
- campagne `scripted-relative-wall-trajectory-campaign-v1` répétant le diagnostic relatif à plusieurs phases ;
- comparaison vitesse analytique / vitesse de paroi mesurée ;
- agrégation de la pénétration, du flux entrant, de la fumée interne, de la divergence et des métriques CPU/GPU ;
- capture PNG optionnelle près du pic de vitesse et SHA-256 dans le rapport ;
- sauvegarde/restauration du document logique et des champs `RGBA16F` disponibles ;
- classification `provisional-relative-wall-thresholds-v1` en GO, GO conditionnel ou NO-GO ;
- rapport autonome `schemaVersion: 1`, rapport runtime `schemaVersion: 25` et API navigateur `apiVersion: 10` ;
- scripts `rigid-motion-trajectory:behavior`, `rigid-motion-campaign:check` et `rigid-motion-campaign:behavior` ;
- documentation [`docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md).

### Durci

- aucun readback de campagne par frame ou par sous-pas ;
- un même champ collision et une même pose de référence pendant toute la campagne ;
- exclusion mutuelle avec les autres diagnostics et restaurations ;
- protection générationnelle contre les résultats tardifs ;
- retour systématique à la pose initiale et tentative de restauration dans un bloc de finalisation.

### Limites

- seuils provisoires non calibrés sur GPU réel ;
- un seul solide mobile sélectionné ;
- SDF de référence warpée, sans cut-cell mobile exacte ;
- pas de couplage bidirectionnel ni de combustion physique ;
- build Vite et exécution WebGPU non validés dans l'environnement de génération.

### Gate suivante

`0.6.6-browser-scripted-rigid-motion-campaign-validation`

## 0.6.6-alpha.2 — diagnostic relatif à la paroi mobile — 2026-08-03

### Ajouté

- diagnostic utilisateur `warped-reference-sdf-relative-moving-wall-flux-v1` pour le mode `selected-rigid` ;
- comparaison du flux absolu `u · n` et du flux relatif `(u - u_wall) · n` ;
- trois readbacks ponctuels `RGBA16F` : vitesse, fumée/température/âge et divergence ;
- reconstruction CPU de la SDF de référence warpée, avec normales tournées vers la pose courante ;
- mesures de pénétration relative, flux entrant/sortant/net, vitesse de paroi, fumée et température dans le solide, vitesse relative et divergence d’interface ;
- Worker `rigidMotionDiagnostics.worker.ts`, fallback asynchrone et annulation générationnelle ;
- actions **Mesurer flux relatif** et **Exporter paroi** ;
- rapport autonome `schemaVersion: 1` ;
- rapport runtime passé à `schemaVersion: 24` ;
- API navigateur passée à `apiVersion: 8` ;
- scripts `rigid-motion-diagnostic:check` et `rigid-motion-diagnostic:behavior` ;
- documentation [`docs/RIGID_MOVING_WALL_DIAGNOSTICS.md`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/RIGID_MOVING_WALL_DIAGNOSTICS.md).

### Durci

- aucune lecture GPU ajoutée à la boucle par frame ou par sous-pas ;
- exclusion mutuelle avec les autres diagnostics et restaurations Volume3D ;
- invalidation du rapport après changement de pose de référence, reconstruction collision, reset, profil ou backend ;
- protection contre les résultats Worker tardifs ;
- publication par `window.__FLAME_LAB_RIGID_MOTION_RESULT__` et l’événement `flame-lab:rigid-motion-diagnostic-complete`.

### Corrigé

- sampling trilineaire des champs `RGBA16F` au centre des blocs lorsque le diagnostic sous-échantillonne la grille ;
- usage de `VolumeMetrics.simulatedSeconds` pour l’obsolescence des diagnostics temporels ;
- annotation explicite du paramètre optionnel du sweep de pression ;
- contexte de calibration verrouillé typiquement sur le mode littéral `clamp`.

### Limites

- interface mobile estimée depuis la SDF de référence warpée, et non depuis une cut-cell mobile exacte ;
- un seul solide rigide sélectionné ;
- pas de couplage dynamique à deux voies ni de plusieurs vitesses de paroi ;
- compilation TSL, readbacks WebGPU et métriques réelles non validés dans l’environnement de génération.

### Gate suivante

`0.6.6-browser-relative-wall-diagnostic-validation`

## 0.6.6-alpha.1 — solide rigide sélectionné — 2026-08-03

### Ajouté

- mode collision `selected-rigid` limité à un émetteur sélectionné ;
- méthode `reference-field-rigid-warp-moving-wall-v1` ;
- apertures mobiles `warped-sdf-face-fraction-v1` ;
- mapping monde courant vers champ de référence ;
- transformation des normales vers la pose courante ;
- vitesse de paroi `v + omega × (x-c)` ;
- divergence combinant flux fluide et flux de paroi ;
- projection relative free-slip/no-slip ;
- clamps de vitesse linéaire et angulaire ;
- contrôles React, persistance de scène, métriques et rapport runtime `schemaVersion: 23` ;
- `docs/RIGID_MOVING_SOLIDS.md` ;
- tests `rigid-motion:check` et `rigid-motion:behavior`.

### Limites

- un seul solide mobile sélectionné ;
- translation/rotation avec échelle uniforme constante ;
- aucune rotation exacte du champ directionnel `packedApertures` ;
- aucune revoxelisation par frame ;
- pas de solide déformable, de skinning, de plusieurs solides mobiles ou de couplage bidirectionnel ;
- compilation TSL, exécution WebGPU, pénétration relative et coût GPU non validés dans l'environnement de génération.

### Gate suivante

`0.6.6-browser-rigid-motion-validation`

## 0.6.5-alpha.4 — convergence de pression à état identique — 2026-08-03

### Ajouté

- diagnostic `same-rhs-same-warm-start-jacobi-iteration-sweep-v1` ;
- sweep Jacobi par défaut `2 / 4 / 6 / 8 / 12 / 16` ;
- calcul du RHS et de la divergence une seule fois pour l’ensemble du sweep ;
- restauration du même warm start `pressureA` avant chaque budget ;
- un readback `RGBA16F` de pression par point, uniquement sur action utilisateur ;
- résidus `L1`, `L2` et `L∞` globaux et restreints aux petites cellules ;
- retrait de la jauge additive avant comparaison des champs de pression ;
- détection des hausses non monotones et des retours décroissants ;
- recommandation `lowest-iteration-within-residual-floor-tolerance-v1` ;
- rapport autonome de convergence `schemaVersion: 1` ;
- rapport runtime passé à `schemaVersion: 22` ;
- API navigateur passée à `apiVersion: 7` ;
- commandes `pressure-convergence:check` et `pressure-convergence:behavior` ;
- documentation [`docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md).

### Durci

- restauration finale de `pressureA` dans un `finally` ;
- destruction systématique de la texture scratch ;
- protection générationnelle contre les résultats tardifs ;
- exclusion mutuelle avec les autres readbacks et opérations Volume3D ;
- obsolescence du rapport après modification de la géométrie, de la stabilisation, du seuil ou du temps simulé ;
- aucune lecture GPU ajoutée à la boucle par frame.

### Limites

- la recommandation dépend de l’état de simulation capturé ;
- le sweep ne prouve pas la convergence asymptotique ;
- l’oracle CPU ne prouve pas la parité du WGSL généré par TSL ;
- l’exécution WebGPU réelle reste à valider sur Windows 11, Chrome/Edge et NVIDIA.

## 0.6.5-alpha.3 — diagnostic runtime du RHS GPU — 2026-08-03

### Ajouté

- diagnostic utilisateur `dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1` ;
- replay de `clamp` et `redistribute-rhs` sur la même vitesse pré-projection ;
- sauvegarde et restauration GPU → GPU de `pressureA` ;
- cinq readbacks ponctuels `RGBA16F` : RHS brut, divergence et pression des deux chemins ;
- rééchantillonnage CPU `threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1` du champ collision vers la grille fluide ;
- métriques de conservation globale du RHS extensif ;
- comparaison GPU / miroir CPU à un anneau ;
- résidus de pression `L1`, `L2` et `L∞`, globalement et sur petites cellules ;
- affichage des volumes lus et des durées CPU ;
- export JSON autonome `schemaVersion: 1` ;
- rapport runtime passé à `schemaVersion: 21` ;
- API navigateur passée à `apiVersion: 6` ;
- scripts `runtime-aperture:behavior`, `small-cell-gpu-diagnostic:check` et `small-cell-gpu-diagnostic:behavior`.

### Durci

- destruction du scratch de pression dans un `finally`, y compris si la copie ou le diagnostic échoue après allocation ;
- protection générationnelle contre les résultats arrivant après un rebuild collision ;
- obsolescence fondée sur la géométrie, les seuils, la force de redistribution et les itérations de pression ;
- exclusion mutuelle avec les autres readbacks et analyses Volume3D ;
- aucun readback ajouté à la boucle par frame.

### Limites

- le diagnostic ne prouve pas la parité formelle TSL/WGSL ;
- il ne prouve pas la conservation locale cut-cell ;
- il ne remplace pas l'oracle Weighted State Redistribution à voisinages recouvrants ;
- l'exécution WebGPU réelle reste à valider sur Windows 11, Chrome/Edge et NVIDIA.

## 0.6.5-alpha.2 — redistribution GPU expérimentale du RHS — 2026-08-02

- ajout du mode opt-in `redistribute-rhs`, le clamp restant le mode par défaut ;
- nouvelle méthode `open-face-weighted-pressure-rhs-gather-v1` ;
- scission de la divergence en `volume/divergence-raw` et `volume/divergence-finalize` ;
- redistribution à un anneau du RHS pré-normalisé selon les apertures partagées et les fractions fluides destinataires ;
- force de mélange et ouverture minimale de transfert configurables ;
- un dispatch compute supplémentaire par sous-pas ;
- utilisation de `pressureB` comme scratch avant la première itération Jacobi, sans perdre le warm start de `pressureA` ;
- documentation du couplage `divergence × fraction stabilisée = RHS extensif effectif` dans le Jacobi courant ;
- miroir CPU pur et tests de conservation globale normalisée par la norme L1, identité, isolation, valeurs non finies et parité scatter/gather ;
- le sweep de seuil force explicitement le clamp avec contexte `closed-all-static-clamp-v3` ;
- distinction explicite entre le gather GPU simplifié et l'oracle CPU à voisinages recouvrants ;
- rapport runtime passé à `schemaVersion: 20` ;
- commandes `small-cell-gpu:check` et `small-cell-gpu:behavior` ;
- documentation `SMALL_CELL_GPU_RHS_REDISTRIBUTION.md` et gate navigateur dédiée ;
- aucune revendication de Weighted State Redistribution complète, de redistribution des scalaires ou de validation WebGPU réelle.

## 0.6.5-alpha.1 — référence conservative des petites cellules — 2026-08-02

- ajout de `smallCellStateRedistribution.ts` avec détection des petites cellules, voisinages recouvrants guidés par les faces ouvertes et pondération d’appartenance ;
- méthodes `open-face-priority-overlapping-neighborhood-v1` et `equal-ownership-weighted-state-redistribution-v1` ;
- comparaison déterministe du clamp actif et de la redistribution sur `zero-sum-cut-cell-pressure-rhs-v1` ;
- tests de conservation pondérée, état constant, bornes convexes, identité, voisinages isolés et valeurs non finies ;
- Worker dédié avec fallback asynchrone, annulation générationnelle et intégration lifecycle ;
- panneau d’étude, export JSON, événement navigateur et API étroite passée à `apiVersion: 5` ;
- rapport runtime passé à `schemaVersion: 19` avec limites explicites : oracle CPU uniquement, aucun remplacement du clamp GPU actif ;
- commandes `small-cell:check`, `small-cell:behavior` et `small-cell:benchmark` ;
- documentation `SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md` et roadmap 0.6.5 actualisée.

## 0.6.4-alpha.2 — union coplanaire booléenne et cohérence du packing — 2026-08-02

- remplacement de la somme signée/clampée des polygones coplanaires par `vertical-decomposition-even-odd-or-union-v1` ;
- nouvelle référence `plane-contour-even-odd-boolean-union-shared-face-v2` ;
- combinaison explicite `pair/impair(contours) OR union(coplanaires)` ;
- métriques de recouvrement, aire de double comptage supprimée et comparaison avec l’ancien accumulateur ;
- budget global de tests segment/segment ;
- chemins rapides exacts pour contour unique, polygone unique, doublons canoniques, triangulations disjointes et inclusion convexe ;
- chemin direct dans l’accumulateur par plan pour les cellules à candidat unique et comparaison legacy limitée aux plans comportant réellement des patches coplanaires ;
- méthode cut-cell active `shared-face-boolean-union-divergence-volume-v2` ;
- diagnostic `rgba8-shared-face-cell-volume-operator-consistency-v1` utilisant le packer runtime ;
- contrôle de la borne de demi-marche `uint8`, des frontières négatives implicites et de la perturbation de l’opérateur de pression ;
- oracle de pression borné à 131 072 cellules pour éviter un coût CPU/Float64 disproportionné ;
- cache de voxelisation invalidé par la version de clé 4 ;
- panneau et rapport runtime enrichis ; rapport runtime passé à `schemaVersion: 18` ;
- ajout des commandes `polygon-boolean:behavior`, `cutcell-packed:behavior` et `polygon-boolean-cutcell:check` ;
- validation navigateur/WebGPU toujours requise.

## 0.6.4-alpha.1 — faces et volumes cut-cell cohérents — 2026-07-31

- ajout du mode actif expérimental `geometric-cutcell`, méthode `shared-face-polygon-divergence-volume-v1` ;
- réutilisation des fractions polygonales partagées `openX/openY/openZ` et construction d’une fraction volumique géométrique par cellule ;
- clipping exact des triangles candidats contre les AABB des cellules ;
- intégration des moments de surface orientés et trois estimations indépendantes de volume par théorème de la divergence ;
- consensus médian X/Y/Z, métriques d’écart axial, détection des cellules incohérentes et contrôle du volume global ;
- correction automatique d’un winding global inversé et prise en charge des cavités correctement orientées ;
- correction des triangles coplanaires aux faces de cellule afin d’éviter un double comptage local ;
- encodage des fractions fluides géométriques dans le canal alpha du champ `packedApertures RGBA8` existant ;
- fallback automatique `geometric-cutcell → sdf` pour géométrie ouverte, non-manifold, orientation indéterminée ou volumes incohérents ;
- ajout du diagnostic `Fraction fluide de cellule` ;
- rapport runtime général passé à `schemaVersion: 17` avec métriques cut-cell détaillées ;
- persistance du mode dans le document de scène et clé de cache collision version 3 ;
- ajout des scripts `cutcell:check` et `cutcell:behavior` ;
- tests cube aligné, cube décalé, winding inversé, cavité, quantification RGBA8, fallback ouvert et budgets ;
- correction des helpers `finite()` pour le typecheck strict ciblé des modules de contours et d’apertures ;
- aucune dépendance runtime ni texture GPU permanente supplémentaire ;
- build Vite et validation WebGPU réelle encore à exécuter.

## 0.6.3-alpha.2 — apertures par contours dans le solveur — 2026-07-31

- ajout du mode actif `geometric-contour`, méthode `plane-contour-even-odd-scanline-8x-v1`, pour construire le champ d’apertures partagé depuis les intersections triangle/plan ;
- assemblage des segments en contours et remplissage pair/impair par scanlines ;
- publication du champ contour dans le même `packedApertures` RGBA8 que les modes SDF et occupation 2× ;
- distinction machine-readable entre mode demandé, mode actif, fallback et raison ;
- fallback automatique `geometric-contour → sdf` sur chaînes ouvertes, nœuds non-manifold, scanlines impaires ou triangles non finis ;
- conservation des avertissements de la tentative géométrique après fallback ;
- ajout d’une référence CPU/Worker indépendante `plane-contour-even-odd-shared-face-v1` ;
- comparaison de la référence à la SDF et au champ RGBA8 réellement consommé par le solveur ;
- décodage explicite des faces positives partagées X/Y/Z, quantification comprise ;
- rapport autonome de référence passé à `schemaVersion: 2` ;
- rapport runtime général passé à `schemaVersion: 16` ;
- API navigateur passée à `apiVersion: 4` ;
- ajout des scripts `geometric-faces:check`, `geometric-faces:behavior` et `geometric-faces:benchmark` ;
- tests du mode contour fermé et du fallback sur géométrie ouverte ;
- UI enrichie avec mode demandé/actif, fallback, MAE/RMSE actif et comparaison SDF ;
- aucune dépendance runtime supplémentaire ;
- build Vite et validation WebGPU réelle encore à exécuter.

## 0.6.3-alpha.1 — champs d’apertures partagés — 2026-07-30

- ajout d’un troisième champ collision `RGBA8` pour les faces +X/+Y/+Z et la fraction fluide ;
- stockage d’une valeur quantifiée unique par face interne, relue par les deux cellules adjacentes ;
- reprojection face-centrée du champ collision vers la grille simulation avec interpolation linéaire ;
- symétrie conservée sur des grilles non commensurables par évaluation d’une coordonnée physique de face identique ;
- remplacement de la reconstruction TSL redondante par `sampleCollisionStencil()` ;
- mode par défaut `sdf-shared-positive-faces-rgba8` ;
- mode expérimental `geometric-supersampled-occupancy-2x` avec seconde voxelisation Worker ;
- agrégation de quatre sous-faces et huit sous-voxels par cellule grossière ;
- évitement de l’analyse de composantes haute résolution lorsque son seuil est désactivé ;
- transfert Worker, cache SHA-256/LRU et lifecycle étendus au troisième payload ;
- clé de cache sensible au mode, au supersampling et au budget géométrique, avec canonicalisation des valeurs par défaut ;
- contexte de calibration étendu au constructeur d’apertures ;
- budget permanent collision porté de 8 à 12 octets par voxel ;
- rapport runtime général passé à `schemaVersion: 15` ;
- ajout de `shared-aperture:behavior` et extension des tests voxelizer/cache ;
- clipping triangle/face exact toujours inactif ;
- build npm et validation WebGPU réelle encore à exécuter.

## 0.6.2-alpha.2 — calibration des apertures et oracle CPU — 2026-07-30

- ajout des préréglages provisoires `Précis 0.02`, `Équilibré 0.10` et `Robuste 0.20` ;
- ajout d’un sweep utilisateur `0.02 / 0.05 / 0.10 / 0.20 / 0.35` ;
- sauvegarde/restauration de scène et tentative de préservation des champs pendant le sweep ;
- warmup à temps simulé, fenêtre runtime et readback collision ponctuel pour chaque seuil ;
- comparaison pénétration, flux entrant, fumée dans le solide, divergence et coût CPU/GPU ;
- recommandation déterministe `lowest-admissible-within-25-percent-v1`, avec fallback minimax ;
- rapport autonome de calibration `schemaVersion: 1` ;
- ajout d’un contexte normalisé de calibration et correction du marqueur d’obsolescence après restauration de scène ;
- API navigateur de test passée à la version 2 ;
- ajout d’un oracle CPU de pression à coefficients variables sur petites grilles manufacturées ;
- ajout de primitives testées d’intersection triangle/plan, clipping triangle/AABB et couverture de face coplanaire ;
- prototype de clipping géométrique conservé inactif dans le runtime ;
- rapport runtime général passé à `schemaVersion: 14` ;
- ajout des scripts `aperture-calibration:check`, `aperture-calibration:behavior`, `aperture-oracle:behavior` et `face-clipping:behavior` ;
- runtime WebGPU et calibration Windows 11/Chrome/NVIDIA encore à exécuter.

## 0.6.2-alpha.1 — apertures de faces SDF — 2026-07-30

- reconstruction d'ouvertures continues au centre des faces depuis la fraction solide filtrée ;
- divergence par flux de face et volume fluide stabilisé ;
- Jacobi à coefficients variables ;
- gradient de pression pondéré, centré ou unilatéral ;
- clamp configurable des petites cellules ;
- diagnostic `Ouverture des faces` ;
- métriques CPU de faces ouvertes/partielles/fermées ;
- rapport runtime `schemaVersion: 13` ;
- tests purs de reconstruction et d'opérateur de pression.

## 0.6.1-alpha.2 — baseline navigateur automatisable — 2026-07-30

- ajout de cinq fixtures de baseline : théière, cube fermé, plan ouvert, boîte fissurée et solides fragmentés ;
- campagnes Quick, Standard, Stress et Soak 10 min depuis l’interface ;
- orchestration snapshot → fixture → rebuild → warmup → validation → soak → capture → restauration ;
- capture PNG avec SHA-256 et rapport autonome `schemaVersion: 1` ;
- classification `GO`, `GO conditionnel` ou `NO-GO` ;
- autorun par query string `?flameBaseline=...` ;
- API étroite `window.__FLAME_LAB_TEST_API__` et événement `flame-lab:baseline-complete` ;
- intégration de la dernière campagne dans le rapport runtime `schemaVersion: 13` ;
- ajout de `browser-baseline:check` et `browser-baseline:behavior` ;
- correction du parsing des paramètres query absents afin de conserver les valeurs du préréglage ;
- scène utilisateur restaurée après la campagne, avec tentative de préservation des champs RGBA16F.

## 0.6.1-alpha.1 — validation runtime collision à la demande — 2026-07-29

- ajout d’un readback utilisateur ponctuel de `velocity`, `dye` et `divergence` ;
- ajout d’un Worker dédié avec fallback asynchrone et annulation générationnelle ;
- calcul du flux normal entrant/sortant estimé sur l’interface SDF ;
- calcul du ratio de pénétration et des vitesses normales moyenne/RMS/maximum ;
- calcul de la fumée, température et vitesse résiduelles dans la fraction solide ;
- calcul des normes de divergence dans le fluide et près de l’interface ;
- ajout de suites de reconstruction `1`, `10` et `50` itérations ;
- synthèse minimum, p50, p95, maximum et hits/misses du cache ;
- ajout d’une carte UI, d’un export JSON autonome et d’un marqueur de révision obsolète ;
- rapport runtime passé à `schemaVersion: 11` ;
- ajout de `npm run collision-validation:behavior` ;
- ajout de la documentation `COLLISION_RUNTIME_VALIDATION.md` ;
- aucune lecture GPU ajoutée à la boucle par frame ;
- build npm et exécution WebGPU réelle toujours à valider.

## 0.6.0-alpha.3 — qualité géométrique, extraction coopérative et cache collision — 2026-07-29

- ajout des sources de collision `all`, `combustible` et `selected-emitter` ;
- extraction world-space du triangle soup rendue coopérative, annulable et protégée contre les résultats tardifs ;
- ajout d’une fermeture morphologique 26-voisins bornée à deux passes ;
- ajout d’un filtre optionnel des petites composantes solides 6-connexes ;
- analyse des composantes solides, de surface et d’intérieur ;
- ajout des métriques de plus grande composante, fragments retirés, voxels isolés et contacts frontière ;
- ajout d’un risque de fuite heuristique `none/low/medium/high` ;
- ajout des diagnostics `solid-surface` et `solid-interior` ;
- ajout d’un cache LRU de session pour les deux payloads collision RGBA8 ;
- clé cache SHA-256 fondée sur les triangles world-space exacts et toutes les options de voxelisation ;
- copies immuables à l’entrée et à la sortie du cache ;
- budget cache dépendant du profil, borné entre 32 et 128 Mio ;
- séparation des timings extraction, hash, cache/Worker, upload et total ;
- rapport runtime passé à `schemaVersion: 10` ;
- ajout de `npm run solid:cache` et extension des tests voxelizer ;
- typecheck strict ciblé du voxelizer, cache, client et Worker ;
- transpilation syntaxique des sources TypeScript/TSX ;
- documentation, contrats et roadmap mis à jour ;
- runtime navigateur, build Vite et baseline Windows/NVIDIA toujours à valider.

## 0.6.0-alpha.2 — SDF euclidienne, normales et interface sous-voxel — 2026-07-29

- remplacement de la distance Manhattan par une transformée de distance euclidienne séparable et anisotrope en unités monde ;
- calcul de normales sortantes par gradient de la distance signée ;
- ajout d’une fraction solide sous-voxel heuristique dérivée de la SDF ;
- séparation du champ collision en deux textures RGBA8 : occupation/SDF/fraction et normales/validité ;
- double transfert Worker et publication atomique des payloads ;
- passage du coût collision structurel de 4 à 8 octets par voxel ;
- filtrage linéaire des champs collision ;
- push-out SDF des backtraces de vitesse et de scalaires ;
- pondération de l’advection, de la divergence, de Jacobi, des scalaires et des émissions par la fraction fluide ;
- suppression de la composante de vitesse entrant dans la normale sortante ;
- conservation d’une garde cartésienne pour les voisins presque entièrement solides ;
- ajout du réglage « Correction sous-voxel » ;
- ajout du diagnostic `solid-normal` ;
- rapport runtime JSON passé à `schemaVersion: 9` ;
- métriques de méthode de distance, taille minimale de cellule, bande monde et nombre de normales valides ;
- tests de distance diagonale, métrique anisotrope, normales, fraction, déterminisme et double payload ;
- budget mémoire et documentation mis à jour ;
- runtime WebGPU, qualité visuelle et flux de frontière toujours à valider sur GPU réel.

## 0.6.0-alpha.1 — voxelisation et collisions statiques — 2026-07-29

- extraction monde d’un triangle soup depuis tous les meshes triangulés compatibles ;
- voxelisation CPU dans un Worker avec fallback contrôlé ;
- test triangle/voxel par separating-axis theorem ;
- coque dilatable, flood-fill extérieur et remplissage intérieur optionnel ;
- distance signée de Manhattan bornée et packing RGBA8 ;
- grilles collision distinctes par profil et budget mémoire mis à jour ;
- Data3DTexture réutilisée sans recréation du renderer ou du GPUDevice ;
- advection de vitesse, divergence, Jacobi et projection conscientes des solides ;
- suppression de fumée/température dans les cellules occupées ;
- paramètre de glissement tangentiel free-slip vers no-slip approximatif ;
- cycle disabled/dirty/building/ready/error avec annulation générationnelle ;
- reconstruction débouncée après ajout, retrait, domaine ou déplacement ;
- rotations automatiques gelées lorsque les collisions sont actives ;
- diagnostics occupation solide et distance signée ;
- rapport runtime JSON passé à `schemaVersion: 8` ;
- scripts `solid:check` et `solid:behavior` ajoutés ;
- tests cube fermé, coque, mesh ouvert, frontière, déterminisme et budget ;
- runtime WebGPU, upload Data3DTexture et collisions visuelles encore à valider.

## 0.5.0-alpha.4 — migration conservatrice et outils de scène — 2026-07-29

- ajout du mode de migration `conservative` pour les changements de profil Volume3D ;
- remapping finite-volume séparable de la densité de fumée ;
- interpolation trilineaire bornée de la vitesse, de la température et de l’âge ;
- correction résiduelle de masse globale après quantification RGBA16F ;
- métriques de masse avant/après, erreurs relatives, extrema et itérations de correction ;
- passage du bundle `.flame-scene` à la version 2 ;
- ajout d’un SHA-256 par chunk d’asset et de champ volumétrique ;
- vérification des checksums avant la première mutation du store ;
- compatibilité de lecture maintenue pour les bundles v1 ;
- ajout d’un historique logique borné et coalescé avec undo/redo ;
- protection des références d’assets présentes dans les branches undo et redo ;
- ajout d’une analyse des assets orphelins puis d’une purge confirmée en deux phases ;
- réanalyse atomique des références avant suppression et intersection avec la liste attendue ;
- ajout de la duplication et du renommage des émetteurs ;
- duplication sans copie des fichiers GLB/GLTF en IndexedDB ;
- rapport runtime JSON passé à `schemaVersion: 7` ;
- ajout des tests checksum, historique, garbage collection et migration conservatrice ;
- documentation active et contrats machine-readable mis à jour ;
- runtime navigateur, build Vite et migrations GPU réelles toujours à valider.

## 0.5.0-alpha.3 — persistance de scène et migration de profil — 2026-07-29

- ajout du document `flame-lab-volume-scene`, `schemaVersion: 1` ;
- sérialisation des contrôles, huit émetteurs, slots, surfaces, transforms, lifecycle et timeline ;
- sanitization des documents entrants avant toute allocation GPU ;
- ajout du bundle binaire `.flame-scene` signé `FLAMELAB`, version 1 et sans base64 ;
- embarquement des GLB/GLTF, buffers, textures, chemins relatifs et champs GPU optionnels ;
- validation des offsets, longueurs, overlaps, gaps, tailles et références d’assets ;
- autosave du document dans `localStorage` ;
- persistance best effort des assets dans IndexedDB avec fallback mémoire ;
- refus d’une sauvegarde locale importée lorsque les assets ne sont pas persistés ;
- ajout des modes de migration `reset` et `stretch` nearest-neighbor ;
- capture utilisateur de `velocity` et `dye` par `copyTextureToBuffer` ;
- packing RGBA16F bit-exact avec alignement de lignes à 256 octets ;
- restauration directe ou rééchantillonnée vers les deux ping-pong par `queue.writeTexture` ;
- reset systématique de pression et des accumulateurs après migration ;
- conservation de la scène lors du passage Volume3D ↔ Planar2D et des changements Safe/Balanced/Reference/High ;
- orchestration asynchrone durcie par ID d’opération, `isReady()` et génération de runtime ;
- correction du cas où un snapshot arrive pendant l’initialisation WebGPU ;
- restauration transactionnelle des émetteurs avec un seul repacking final ;
- rejet d’un import malformé avant réservation de son ID ou de son slot ;
- rapport runtime JSON passé à `schemaVersion: 6` ;
- ajout des tests `scene:check`, `scene:behavior`, `scene-document:behavior` et `field-migration:behavior` ;
- tests de signature corrompue, bundle tronqué, chunks superposés, trous, version inconnue et migrations multi-profils ;
- documentation et roadmap mises à jour ;
- runtime navigateur, build Vite et readback GPU réel toujours à valider.

## 0.5.0-alpha.2 — scène multi-émetteurs et timeline — 2026-07-29

- jusqu’à huit émetteurs surfaciques dans un volume partagé ;
- ajout, import, sélection, déplacement et retrait indépendants ;
- paramètres, lumière et vent de mouvement propres à chaque source ;
- buffers de positions/normales partagés avec offsets par émetteur ;
- allocation déterministe du budget par water-filling ;
- une passe d’émission TSL par source active et une résolution atomique commune ;
- lifecycle `off → igniting → burning → extinguishing → off` ;
- timeline à pas fixe avec dates individuelles et événement global de clear ;
- rapport JSON `schemaVersion: 5` ;
- tests statiques et comportementaux multi-émetteurs ;
- échelle atomique réduite à `250 000` pour garantir la borne `uint32` avec huit sources aux maxima de l’interface ;
- watermark de commandes React rendu monotone pendant les imports asynchrones ;
- modification d’un template de timeline : réarmement explicite des triggers concernés ;
- domaine, import, diagnostics et backend Planar2D conservés.

## 0.5.0-alpha.1 — domaine monde configurable — 2026-07-28

### Ajouté

- dimensions, centre et altitude basse du domaine Volume3D configurables ;
- presets Compact, Standard, Large et Haut ;
- boîte filaire des limites ;
- fit à la boîte englobante monde de l’émetteur ;
- tailles physiques des cellules et ratio d’anisotropie dans l’UI ;
- métriques de boîte émetteur dans le runtime ;
- rapport JSON `schemaVersion: 4` ;
- scripts `domain:check` et `domain:behavior`.

### Modifié

- divergence, Jacobi et projection utilisent `Δx/Δy/Δz` ;
- pression/divergence vidées après changement métrique ;
- curl-noise recalculé après changement d’aspect ;
- volume, ombres, lumière, cible et OrbitControls suivent le transform du domaine ;
- calcul de vitesse de l’émetteur fondé sur son centre géométrique ;
- application du nouveau domaine avant reset et suppression du clear pression différé redondant ;
- documentation et roadmap basculées sur le track 0.5.

### Limites

- la grille voxel reste fixée par le profil ;
- le redimensionnement remappe les champs sans resampling conservatif ;
- le runtime navigateur reste à valider.

## 0.4.0-alpha.4 — import GLTF/GLB et émission surfacique — 2026-07-28

- ajout de l’import local `.glb` et `.gltf` avec résolution des `.bin` et images sélectionnés ;
- ajout d’un sélecteur de dossier et d’une base locale issue de `webkitRelativePath` pour les ressources imbriquées ;
- activation de Meshopt via le module Three.js ;
- allowlist locale stricte : URI `data:` et fichiers sélectionnés ; blocage de tous les schémas externes, des URI `blob:` du modèle et des URL protocol-relative ;
- plafonds d’import à 256 fichiers/256 MiB et de catalogue à 10 000 objets/2 048 primitives/500 000 triangles ;
- rejet préalable des modèles exigeant Draco ou KTX2/BasisU ;
- normalisation, centrage et alignement au sol des modèles ;
- catalogue par mesh, groupe et matériau ;
- sélection des primitives combustibles dans React ;
- rejet documenté des `SkinnedMesh`, `InstancedMesh` et triangles dégénérés ;
- calcul des aires dans l’espace local normalisé ;
- CDF déterministe et tirage barycentrique uniforme ;
- remplacement de l’émission par sommets par des buffers de points/normales surfaciques ;
- ajout de deux atomiques `uint32` point fixe par voxel ;
- ajout des passes `clear-emission-accumulator`, `emit-surface-area-weighted` et `resolve-surface-emission` ;
- plafonnement du boost de mouvement et de l’aire simulée pour protéger les accumulateurs ;
- validation analytique de la borne `uint32` avec les maxima exposés par l’interface ;
- conservation de la théière comme fixture intégrée ;
- ajout d’une fixture GLTF de même aire à 2 et 126 triangles ;
- ajout d’un bouton de chargement en un clic de cette fixture par le pipeline d’import réel ;
- ajout d’un test statistique indépendant de la tessellation ;
- décodage et contrôle structurel du buffer binaire de la fixture : accessors, indices, 2/126 triangles et aires égales ;
- garde-fous contre les positions/normales non finies lors du prétraitement des surfaces ;
- passage du rapport runtime au schema 3 ;
- durcissement du narrowing TypeScript lors de l’application d’une sélection après import ;
- mise à jour des budgets mémoire, de la documentation et des contrôles statiques ;
- tentative npm toujours bloquée par le réseau, sans lockfile ni build revendiqué.

## 0.4.0-alpha.3 — coupes volumétriques et profilage GPU — 2026-07-28

- ajout des vues de coupe `XY`, `XZ` et `YZ` ;
- ajout des diagnostics densité, température, âge, vitesse, pression, divergence et curl ;
- ajout du gain d’affichage et d’une grille de référence ;
- désactivation du tone mapping ACES pour les vues diagnostiques ;
- ajout d’une capture PNG du rendu ou de la coupe active ;
- demande optionnelle de la feature WebGPU `timestamp-query` ;
- repli automatique vers un device sans timestamps lorsqu’un pilote annonce puis refuse la feature ;
- protection par génération contre les résultats de profiling terminant après un reset ou un teardown ;
- activation de `trackTimestamp` dans `WebGPURenderer` ;
- résolution asynchrone basse fréquence des pools compute et render ;
- métriques GPU courantes, p50/p95 et état de disponibilité ;
- passage du rapport runtime JSON au schema 2 ;
- mise à jour des paramètres bloom sans reconstruction du graphe tant que sa structure ne change pas ;
- extinction temporelle de la lumière indépendante du framerate ;
- parser/transpilation TypeScript et typecheck strict interne sur stubs temporaires, sans prétendre valider les API externes ;
- documentation des limites, du coût de lecture et de l’absence de readback par frame ;
- incident npm 503 confirmé dans l’environnement de génération.

## 0.4.0-alpha.2 — observabilité CPU et rapport runtime — 2026-07-28

- ajout des métriques CPU frame/simulation/rendu, courantes et p50/p95 ;
- ajout du comptage des dispatches par frame et des sous-pas ;
- distinction entre temps simulé et temps demandé abandonné ;
- compteur de frames en surcharge ;
- snapshot des limites et features WebGPU utiles ;
- affichage du budget CPU p95 et des caveats de mesure ;
- export local d’un rapport runtime JSON ;
- mémoire estimée, canvas et DPR ajoutés aux diagnostics ;
- reset des fenêtres de mesure avec le volume ;
- correction documentaire du budget de huit textures RGBA16F ;
- incident npm 503 et limites de validation consignés.

## 0.4.0-alpha.1 — Volume3D dual backend — 2026-07-28

- ajout du backend volumétrique Three.js/TSL à côté du solveur Planar2D ;
- huit textures 3D `rgba16float` et dix passes compute, clear inclus ;
- advection 3D, flottabilité, curl-noise, Jacobi, projection et émission théière ;
- ray marching, absorption, scattering, ombres, denoise et bloom ;
- arrêt/rallumage de l’émission avec persistance de la fumée ;
- profils Safe, Balanced, Reference et High avec estimation mémoire ;
- partage strict du même `GPUDevice` avec `WebGPURenderer` ;
- `DisposableScope` pour le lifecycle async sous React StrictMode ;
- reset du volume sans recréer le renderer, le device ou les textures ;
- séparation des panneaux Planar2D/Volume3D et bascule de backend ;
- provenance Three.js r185, licence MIT et delta local documentés ;
- documentation active, roadmap runtime et validation alpha.

## 0.3.3-handoff — 2026-07-28

- ajout d’un statut machine-readable `handoff.json` ;
- décisions exécutives, runbook de baseline et séquence de PR durcis ;
- contrat multi-backend, lifecycle GPU, gate Slang 3D et protocole de parité ;
- budgets, observabilité, validation physique, risques et work packages ;
- lock exact Three.js r185 avec commit et Git blob SHA ;
- scripts de fetch, provenance, politique package, notices et docs ;
- workflows CI statique/build reproductible et templates GitHub ;
- prompts Copilot bornés par PR ;
- politique UI, assets, sécurité, reproductibilité et presets versionnés ;
- contrôle d’intégrité étendu aux fichiers non enregistrés dans le manifeste ;
- audit statique du code avec risque de lifecycle asynchrone identifié ;
- politique stricte de corrections PR-000 ;
- specs lifecycle/device loss et pas de temps ;
- budget mémoire GPU et estimateur sans dépendance ;
- spécification du rendu volumétrique ;
- backlog `FLAME-*`, protocole agent et graphe de tâches JSON validé.


## 0.3.1-handoff — 2026-07-28

- ajout du handoff complet GitHub Copilot ;
- conservation intégrale du code v0.3 ;
- roadmap révisée avec tracks Volume3D et Planar2D low-Mach ;
- audit open source et règles de provenance ;
- protocole de baseline et critères d’acceptation ;
- archives des jalons v0.1, v0.2 et v0.3 ;
- captures de référence de la théière ;
- instructions permanentes Copilot/agents ;
- vérification des liens locaux et génération de manifeste étendue.


## 0.3.0 — MAC / BFECC / multigrille / SDF / CFL

- remplacement de la vitesse collocée par deux champs de faces MAC `R32F` ;
- ajout de l’advection BFECC bornée pour `u`, `v` et les quatre scalaires ;
- ajout d’une pyramide de réduction GPU du maximum de vitesse ;
- ajout d’un clamp de pas temporel fondé sur le nombre CFL, sans readback ;
- remplacement de Jacobi mononiveau par six niveaux multigrille et cycles V ;
- ajout d’obstacles analytiques SDF et de conditions de non-pénétration ;
- ajout des diagnostics divergence, obstacle et CFL ;
- passage de onze à vingt kernels Slang/WGSL ;
- extension des contrôles statiques et de la documentation numérique.

## 0.2.0 — Fluid MVP

- remplacement de la flamme procédurale par onze passes CFD ;
- ajout des champs ping-pong vitesse, scalaires et pression ;
- ajout flottabilité, vorticité, pression et réaction fuel/O₂ ;
- ajout de sept vues de diagnostic et de trois presets ;
- maintien d’un GPUDevice unique et de l’interopération ExternalTexture ;
- ajout de contrôles statiques pour les shaders et l’architecture.

## 0.1.0 — Interop spike

- validation Slang → WGSL → GPUTexture → ExternalTexture → Three.js.
## 0.6.6-alpha.3 — espacement du débruitage bilatéral — 2026-10-02

- L'espacement des échantillons du filtre reste unitaire ; la largeur du noyau
  n'agrandit plus aussi la distance entre ses échantillons. Les budgets du
  profil et les deux passes existantes restent conservés.
- Régression CPU avec les coefficients de la version Three.js pinée : contraste
  d'une structure fine, suppression d'un grain alterné et coût borné. Compilation
  et captures du foyer observées dans le navigateur macOS ; qualification visuelle
  complète, pied lumineux et baseline de performance restent ouverts (E4).
## 0.6.6-alpha.3 — choix d’état à l’import — 2026-10-03

- Un fichier vérifié est présenté avant le remplacement de la scène. Avec des
  champs capturés, choisir leur reprise ou la réinitialisation du feu et de la
  fumée ; le chargement arrive toujours en pause. Annuler conserve la scène.
- Le message final utilise le résultat du moteur : copie à grille identique,
  étirement, conservation de masse globale de fumée ou réinitialisation. La
  présence de champs dans le fichier ne vaut plus confirmation de leur reprise.
- Document v4 et bundle v2 conservés ; aucun readback ni nouveau transfert GPU.
## 0.6.6-alpha.3 — brillance du film et résidu mat — 2026-10-03

- La texture de présentation existante encode stock, chaleur, eau et couverture
  en UNORM8 linéaire prémultiplié, pour préserver l’état au bord transparent.
  Les champs CPU, le front et l’émission restent inchangés.
- Matériau diélectrique : carburant froid brillant, résidu sec rugueux, eau
  remouillant localement le résidu sans recréer de stock. Reflet de studio
  artistique dépendant de la caméra et normales de bord sans déplacement.
- Même plaque, texture et draw ; aucun nouvel environnement, capture,
  dispatch ou readback. Deux échantillons de texture supplémentaires pour
  les normales du bord ; coût de rendu à qualifier.
