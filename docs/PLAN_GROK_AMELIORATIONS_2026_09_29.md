# Plan d’amélioration — Flame Lab

29 septembre 2026 · Proposition issue du [bilan concurrentiel](BILAN_CONCURRENTIEL_2026_09_29.md).

Reprise directe par Codex le 30 septembre 2026 à la demande de l’utilisateur, sans Grok. Le nom historique du fichier est conservé pour les liens existants.

## Mandat et décision

Conserver l’identité sombre/ambre et améliorer les parcours existants. Priorité : un premier résultat rapide, des commandes cohérentes et un export facile à trouver. Ne pas lancer un nouveau redesign global.

La roadmap active, les contrats AGENTS et la gate `0.6.6-browser-scripted-rigid-motion-campaign-validation` restent normatifs. Ce plan n’autorise ni fusion de tranches physiques et UX, ni reprise des extractions abandonnées. 2D et 3D restent ensemble.

**Exécution dans le dépôt par Codex.** Les modifications du solveur, de chimie et de transport liquide restent dans les lots techniques avec revue spécialisée prévus par la roadmap. Les résultats d’une revue documentaire et ceux d’une exécution réelle restent distincts.

## Ordre proposé

Charges S/M/L relatives, sans promesse de délai. Une intention technique par lot ; les campagnes GPU sont séquentielles. Les numéros ci-dessous sont des priorités produit, pas un changement de la gate physique normative.

| Lot | Priorité / charge | Dépendance | Travail et livrable | Acceptation / preuve | Repli |
|---|---|---|---|---|---|
| G0 — État et preuves cohérents | P0 / M | Aucune | Réconcilier README, statut machine, handoff et contrats v4/v2 ; identifier recette et source des preuves ; rétablir un lancement Portly utilisable | Aucun résultat transféré à un nouveau build ; `validate:project` passe ; contrôle de provenance approprié à la cible passe après préparation du build ; tableau preuves actuelles/historiques/manquantes | Aucune modification des solveurs ; garder les rapports historiques avec leur identité |
| G1 — Parcours entre ateliers | P1 / M | G0 pour QA runtime | Spécifier puis implémenter une seule entrée Flamme 2D / Volume 3D / Liquides expérimentaux, avec les modes internes existants ; conserver Création/Labo | Chaque atelier trouvé sans explication ; changement de mode et reset compris ; pas de perte de document logique ; clavier et retour de focus vérifiés | Restaurer seulement le diff du shell de ce lot |
| G2 — Panneau liquide et premier geste | P1 / M | G1 | Prioriser outils et exemple existant ; regrouper options avancées et bilan ; centraliser transport ; onboarding orienté tâche | Eau/carburant et exemple trouvés immédiatement ; Pause/Pas cohérents ; bilan uniquement sur action explicite ; grille/modèle annoncent leur reset | Ancienne présentation conservée dans le diff, mêmes handlers et moteur |
| G3 — Lisibilité et responsive | P1 / M | G1–G2 | Conserver libellés essentiels, améliorer aides critiques, réduire occupation par la bibliothèque ; garder densité et Présentation existantes | Captures 360/768/1280/1440, zoom 200 %, clavier, focus visible, motion réduit ; aucun contrôle principal inaccessible ; distinguer mobile consultatif et atelier desktop | Revenir aux styles de ce lot sans toucher aux commandes |
| G4 — Six effets réellement convaincants | P1 / L | G0, baseline attestée | Contre-revue des six presets à taille vignette et plein écran ; séquences de mouvement, grain, saturation du pied, silhouette, fumées, raccords | GO/NO-GO par effet, même recette et qualité déclarées ; seed, pas, caméra, profil demandé/effectif et identités conservés ; tout preset modifié est rejoué et recapturé | Rétablir ensemble preset, recette, médias et sidecar de ce lot ; tout changement shader éventuel devient un lot distinct |
| G5 — Export utilisable | P1 / M | G1, G4 pour médias | Rendre PNG HQ et flipbook existants visibles ; clarifier scène vs image vs atlas ; documenter et essayer un import dans un outil destinataire | Un PNG et un flipbook réellement exportés puis ouverts ; dimensions, alpha, cadence et ordre des frames vérifiés ; annulation/erreur restaurent l’état ; défauts d’alpha documentés | Réutiliser le wizard et le bake actuels ; pas de nouveau format dans ce lot |
| G6 — Qualification de livraison | P0 avant toute affirmation de performance / L | G0 et fin des lots qui changent le runtime | Rejouer les contrôles applicables, Safe 5× et matrice 8×2 sur identité commune ; gate Windows séparée sur matériel réel | Logs, captures, frame p95/p99, erreurs renderer/device et identité ; seuils Safe inchangés 55 FPS p50 / 20 ms p95 ; Balanced reste measure-only | En cas de NO-GO conserver le rapport et revenir uniquement au changement causal identifié |
| R2D — Qualité du mouvement liquide | Recherche séparée / L | Contrats 2D et oracle accepté | Revue du protocole et des planches, puis oracle et A/B d’une seule modification numérique dans un lot technique séparé | Même fixture, état initial, commandes et temps simulé ; bilans/CFL/pression et coût ; images Visuel/Diagnostic du même état ; aucun gain présumé | Transport de référence et option expérimentale désactivée ; jamais abaisser les seuils pour obtenir PASS |

G1–G3 peuvent être spécifiés sur dossier pendant que G0 est résolu ; leur validation interactive exige un runtime réel. G4 et G5 peuvent être préparés séparément, mais aucune campagne GPU simultanée. G6 est obligatoire avant une nouvelle affirmation de qualification ; la gate Windows n’est pas conditionnée par l’achèvement du polish UX et peut être traitée comme une campagne distincte dès qu’une machine cible est disponible.

## Décisions concrètes

### Parcours 3D

1. Ouvrir Volume 3D et montrer la bibliothèque existante comme point de départ.
2. Choisir un effet, puis donner la priorité à la scène et à trois ou quatre contrôles adaptés à cet effet. Conserver les paramètres complets dans l’inspecteur avancé.
3. Regrouper les réglages par intention compréhensible : source, mouvement, apparence. Ne pas rebaptiser une température VFX en mesure physique.
4. Exposer un accès textuel à Exporter qui ouvre les sorties existantes : scène portable, PNG, flipbook. Réutiliser `ViewportCaptureWizard` et la palette actuelle.

### Parcours liquide

1. Afficher l’état expérimental et proposer l’exemple existant de bac à carburant, ou l’outil Eau pour découvrir.
2. Donner la priorité à l’outil actif, au débit/puissance et au rayon. Un seul transport principal ; conserver Pas à proximité de Pause.
3. Placer grille, modèle et autres options structurelles dans une section avancée ; annoncer les réinitialisations avant leur effet.
4. Garder « Capturer le bilan » explicite avec date/temps simulé du dernier résultat. L’ouverture d’un panneau ne doit déclencher aucun readback.
5. Maintenir Visuel/Diagnostic comme un choix d’affichage qui ne modifie pas les champs.

### Revue visuelle des effets

Ne pas utiliser les seules vignettes comme preuve de qualité du moteur. Pour chaque effet : poster à environ 120 px, vue plein écran, séquence temporelle et contrôle de raccord. Examiner contour, séparation cœur/pointes/fumée, variations de silhouette, hauteur, pied et relation au sol. Les défauts du preset, de caméra, du rendu et du solveur doivent être distingués.

Les médias livrés doivent provenir du moteur. Aucun média concurrent ni image générée ne doit remplacer une preuve de rendu. L’alpha du bake actuel est dérivé d’une plaque noire : documenter ses limites plutôt que promettre un export volumétrique équivalent à VDB.

## Mesures de réussite proposées

Ces cibles UX sont nouvelles et non mesurées. Elles ne remplacent pas les gates existantes.

- Test exploratoire avec cinq personnes du public visé : au moins quatre obtiennent un effet ou un versement sans assistance en moins de 60 s.
- Au moins quatre trouvent PNG ou flipbook en moins de 30 s et savent distinguer sauvegarde de scène et export d’image.
- Tous les participants sont informés des champs réinitialisés lors d’un changement structurel ou d’atelier.
- Parcours clavier complet : choisir atelier, effet/outil, pause, réglage, export ou bilan, fermeture et focus restauré.
- Les images de présentation correspondent aux presets appliqués et au profil de capture déclaré ; aucune promesse de qualité identique entre Safe et un rendu plus coûteux.
- Une augmentation de lisibilité ne doit pas masquer la scène ou supprimer des commandes essentielles aux largeurs testées.

## Exécution du 30 septembre 2026

Le dépôt contenait déjà le sélecteur des trois ateliers, le panneau liquide simplifié, le menu d’export et des réconciliations documentaires. Ces travaux préexistants sont conservés. Le complément réalisé ici porte sur les parcours de l’interface, pas sur la physique ni les presets.

- **G1–G2 :** aide en trois étapes propre à chaque atelier ; Espace/Entrée décrits correctement dans le bac ; suppression du reset liquide doublonné dans la barre principale ; fichiers et bilan séparés des réglages structurels ; rayon de l’allumeur nommé selon l’outil ; conséquences de l’import et du changement de grille explicites.
- **G3 :** correction de la largeur des boutons textuels d’export ; texte de l’assistant agrandi ; défilement vertical de l’assistant quand la hauteur manque ; fermeture du sélecteur en cliquant ou en tabulant hors de celui-ci ; Échap et retour de focus ; focus sur le premier contrôle à chaque étape de capture.
- **G5 :** sorties scène/image/animation différenciées par leur usage. Les limites de l’alpha restent affichées. PNG 1280 × 720 et flipbook 4 images à 24 i/s lancés dans Chrome ; messages de succès et retour au viewport observés. Les fichiers eux-mêmes et leur import dans un outil destinataire ne sont pas validés : aucun événement de téléchargement reçu par l’outil, aucun fichier correspondant retrouvé dans Downloads et page interne des téléchargements interdite par la politique du navigateur.

### Vérification et limites

Serveur Portly existant réutilisé sur `http://127.0.0.1:5199/`. Essais interactifs sur le serveur de développement avec HMR, distincts d’une certification du build desktop. Captures à 360, 768, 1280 et 1440 px ; contrôle du panneau liquide, ouverture du bilan sur action explicite, retour entre Liquides et Volume, ouverture de PNG/flipbook, parcours du wizard, Échap et focus après fermeture. Les petits écrans gardent le mode consultatif existant et utilisent le défilement.

Aucune nouvelle erreur console relevée pendant le parcours d’export. Avertissements Three.js TSL déjà présents à l’initialisation (retour dans une Fn inline), non résolus par ce lot UX. Le coach contextualisé est vérifié au niveau source ; le premier lancement n’a pas été rejoué dans un profil vierge. Zoom navigateur 200 %, préférence de mouvement réduit, VoiceOver et étude avec cinq participants non exécutés.

Les copies avant intervention, le diff de ce seul lot, les captures et les logs sont dans `artifacts/ux-followthrough-2026-09-30/`. Ce dossier est local et ignoré par Git. Le repli doit porter seulement sur ce diff ; ne pas restaurer les fichiers depuis HEAD, car l’arbre contenait de nombreux travaux antérieurs.

### Contrôles du dépôt

- `validate:project` : PASS avant intervention et après les modifications ; revalidation finale PASS après correction des scripts.
- `typecheck` et `desktop:build` : PASS avec Node 22.16.0. Le build conserve l’avertissement Vite sur les chunks de plus de 500 kB.
- `build-provenance:check` : PASS avec la même version de Node et la recette `base: ./` ; build `e4f5c7de73704922a46690fc487cf4c949eea200075baacab2ceba4a3429aa82`, sorties `85f806f0da011e0955dc2237829b62b20bac33c5ac6dfc29c8c914a5cb5d7cc4`.
- React Doctor `--scope changed` : 85/100, cinq avertissements de maintenance, mêmes catégories et fichiers qu’avant intervention (68 fichiers analysés). Ce scan ne remplace pas les essais navigateur.
- Deux assertions de textes dans `test-workbench-product.mjs` adaptées au nouveau sélecteur. Six chaînes de sélecteurs mal délimitées corrigées dans les runners de performance et de campagne liquide déjà modifiés dans l’arbre ; `node --check` passe pour ces deux runners. Leurs campagnes GPU n’ont pas été lancées.

### Lots encore ouverts

| Lot | Suite nécessaire |
|---|---|
| G1–G3 | Rejouer le premier lancement dans un profil vierge, le parcours complet VoiceOver/zoom 200 % et les tests avec utilisateurs. Le deuxième lot ci-dessous corrige le Guide et les commandes non pertinentes dans Liquides. |
| G4 | Améliorer puis recapturer les presets ayant reçu NO-GO dans la revue historique ; aucune modification de preset ni attestation visuelle nouvelle dans ce lot. |
| G5 | Vérifier les fichiers PNG/atlas/JSON réellement reçus et les importer dans un outil destinataire ; contrôler alpha, dimensions et ordre des images. |
| G6 | Safe 5× et matrice 8×2 sur une identité commune ; gate Windows 11/Chrome/Edge/NVIDIA sur le matériel cible. Aucun résultat historique ne certifie les sources actuelles. |
| R2D | Poursuivre séparément le protocole physique accepté ; aucun changement numérique dans le lot UX. |

## Deuxième lot du 30 septembre — Guide et commandes par atelier

Le Guide dispose maintenant de parcours distincts pour Flamme 2D et Liquides. Les mesures 3D restent dans le Guide Volume, avec une mention de leur caractère historique. « Revoir la prise en main » est disponible dans le Guide et la palette ; le tutoriel revient à la première étape quand l’atelier change et sort du mode Présentation pour rester visible.

La palette Liquides retire les commandes de look, de diagnostic flamme, de profiler et de modes Création/Labo qui n’agissent pas sur ce bac. Les raccourcis L/P/N correspondants restent inactifs dans cet atelier. Le reset de la palette cible désormais `liquidResetToken`, au lieu du champ flamme 2D ; le routage de la commande desktop est également adapté. Les commandes desktop n’ont pas été exécutées en Electron dans cette passe.

Un défaut clavier a été reproduit puis corrigé : Espace sur Suivant basculait la pause au lieu d’activer le bouton. Les boutons, liens, résumés et contrôles de sélection conservent maintenant leur activation native ; le bac garde son geste de versement existant.

### Recette réellement exécutée

Chrome n’étant plus connecté, les essais ont été poursuivis dans le navigateur intégré, sur le même serveur Portly. Ils valident les parcours, pas une performance GPU.

- Guide Liquides avec commandes, bilan, sauvegarde et limites propres au bac ; Guide Flamme 2D distinct.
- Replay depuis le Guide puis depuis la palette ; parcours complet Suivant/Suivant/Compris au clavier avec Espace ; fermeture par Échap.
- Passage Flamme 2D → Liquides pendant le tutoriel : retour à « 1 / 3 · Premier geste ».
- Depuis Présentation → palette → Revoir la prise en main : retour à l’édition, coach visible et focus sur Passer.
- Après un Pas en pause, capture explicite à `t = 0,01 s` ; reset par la palette ; nouvelle capture explicite à `t = 0,00 s`. Il s’agit d’une vérification du routage du reset, pas d’un test de conservation.
- Guide à 360 et 1280 px : défilement et action de replay accessibles. Le DOM du Guide à 360 px n’a pas de débordement horizontal (clientWidth = scrollWidth = 360).
- Export de scène liquide essayé : l’outil n’a pas reçu d’événement de téléchargement après 15 s. Réception, contenu du fichier et import destinataire restent non attestés ; aucun contournement de la page interne Chrome bloquée lors du premier lot.

Validation finale : `validate:project` avant/après, `typecheck`, `desktop:build` et `build-provenance:check` PASS (Node 22.16.0, base `./`). Build `fff547991195fa07e2d9b687ec12472bea5c11de33154631082bf164052539e8`, sorties `009138173a6349a5729ad2111be0fc003f33e5c90990f307894e44c2bc550301`. Avertissement Vite sur la taille de chunks conservé. React Doctor : **84/100 contre 85 précédemment**, 70 fichiers analysés contre 68 ; les cinq diagnostics JSON sont identiques à ceux du premier lot. Aucun résultat de performance GPU n’est ajouté.

Copies avant intervention, diff isolé, captures et logs : `artifacts/ux-workshop-help-2026-09-30/`. Les fichiers du premier lot et les modifications antérieures sont conservés. Aucun solveur, preset physique, format de scène ou readback par frame n’a été ajouté.

## Lot du 1er octobre — réception et alpha des exports

La réception est maintenant attestée dans une instance Electron isolée : les événements natifs `will-download` produisent des `DownloadItem` terminés, et les fichiers sont relus depuis le disque. Le test ne remplace pas le clic par une interception de Blob. Les essais précédents dans Chrome/IAB restent historiques et ne qualifient pas ces navigateurs.

Un défaut a été reproduit avant correction : le studio restait visible dans les captures transparentes et le flipbook ne forçait pas la plaque noire. Le PNG avait 704 880 pixels d’alpha partiel dans son cadre utile ; les 4 230 072 pixels de l’atlas avaient tous un alpha partiel. Le moteur masque désormais sol et pièce pendant ces exports, utilise le fond noir pour le flipbook alpha et restaure leur visibilité dans `finally`. Les captures opaques gardent le décor.

Recette locale : Electron/macOS, Node 22.16.0, base `./`, profil Safe, Torche, scène gelée après 3 s, rendu fixe à 128 pas pour les stills ; flipbook de quatre images à 24 i/s, départ à 3 s, seed de bake 1179402573. Le seed du still est borné à 65535 par le contrat existant.

| Sortie relue après correction | Résultat sur build `94c5cce5a99b4479…` |
|---|---|
| PNG opaque | 1280 × 720, 368 681 octets, 921 600 pixels opaques |
| PNG transparent | 1280 × 720, 156 888 octets ; alpha nul sur 849 245 pixels (92,2 %), partiel sur 72 355 |
| Atlas PNG | 2398 × 1764, 894 971 octets ; alpha nul sur 3 800 085 pixels (89,8 %), partiel sur 429 987 |
| JSON du flipbook | Quatre cases dans l’ordre 0–3 ; pas 360, 365, 370, 375 ; temps 3,000, 3,041667, 3,083333 et 3,125 s |

Les vrais fichiers alimentent un lecteur Canvas 2D autonome, ouvert dans IAB : lecture/pause et composition sur fonds clair/sombre vérifiées. Un second essai les importe dans **Blender 5.2.1 LTS** : dimensions relues, alpha `STRAIGHT`, matériaux pour le PNG et les quatre cases d’atlas, cadence 24 i/s et UV converties de l’ordre supérieur-gauche du PNG à l’origine inférieure-gauche de Blender. Un `.blend` autonome avec images embarquées et deux compositions PNG sont sauvegardés. Cet essai qualifie l’import, le découpage et la composition CPU ; aucun rendu d’animation Blender, Niagara ou moteur de jeu n’est attesté. La luminance sur fond clair reste faible et l’alpha reste `black-plate-max-channel-unpremultiply-v1`, pas un alpha volumétrique physique.

Une panne d’encodage PNG a été injectée après le reset/avancement du bake. L’erreur remonte, le temps simulé et le budget de rayon sont restaurés, et une capture opaque suivante est effectivement téléchargée. Sur le build final, la comparaison des deux images gelées avant/après les bakes donne un écart moyen de 0,112 niveau par canal sur 255, maximum 60 ; le seuil de contrôle moyen est 0,5. Ce n'est pas une restauration bit-identique ni une preuve de conservation des champs. Les quatre cases découpées de l'atlas ont des SHA-256 distincts. Une annulation en plein bake n’est pas implémentée ni attestée ; les fermetures avant lancement étaient vérifiées dans le lot UX.

`validate:project` avant/après, `desktop:build` et `build-provenance:check` PASS sur ce lot. Build complet `94c5cce5a99b44793df916d8830bb72e2a5eaab708ce5bb93d2bdd5046482b2c`, sorties `8fce4ab9d9f18ffac73a40f673f4fa363b051eacfd821417bd7f982e9b983870`. Script reproductible : `node scripts/run-export-qa-electron.mjs` avec Node 22.16.0 après `npm run desktop:build`. Preuves et rollback incrémental : `artifacts/export-qualification-2026-10-01/`. La baseline de performance et la gate Windows restent ouvertes.

## Lot du 1er octobre — Braise, Panache et recapture des six effets

Les captures de référence sur le build `94c5cce5a99b4479…` reproduisent les deux NO-GO historiques. Un premier candidat éclaircit Braise mais produit une masse rouge trop haute ; son Panache devient presque invisible. Ces médias restent dans les artefacts et ne sont pas installés. Le candidat retenu conserve une température basse et une courte durée de flamme pour Braise, réduit la fumée qui masque la lueur, supprime le vent et resserre le domaine pour mieux résoudre les volutes. Son cadrage est partagé entre la carte et l'application du preset.

Panache réduit fortement la turbulence, garde le vent nul, resserre son domaine horizontal, augmente l'émission et la poussée verticale. La caméra couvre maintenant le pied, la colonne et sa tête, après deux reprises de cadrage. Ces réglages sont des choix de preset ; aucune qualification physique de la fumée n'en découle. Le solveur, les shaders et les profils de qualité restent identiques.

Les six effets sont recapturés ensemble sur `fde34401968561ef84ca49618a927e5f399d515b4f87385928b09edae5d4c978`, avant installation des médias. Sidecar de recette 2 : Safe 64 × 64 × 128, simulationQuality 1, qualité fixe, rendu 128 pas à échelle 1, seed de rendu 1179402573, 48 images à 16 i/s par effet, reset et temps fixes, caméras et empreintes conservés. Les six atlases ont chacun 48 cases distinctes. Total posters + atlases : 275 990 octets (269,5 Kio). Le script accepte désormais `--stage-only` pour revoir une capture sans remplacer les médias publics.

Revue des stills, atlases et lecteur IAB à 120 px :

| Effet | Décision de revue | Réserve restante |
|---|---|---|
| Torche | Réserve | Verticalité tenue, mais corps sombre et stries visibles sur le still agrandi ; preset conservé. |
| Brasier | GO | Le corps lumineux et la turbulence sont lisibles ; détails encore doux sur Safe. |
| Foyer | Réserve | Compact et posé au sol, mais structure peu lisible à petite taille ; preset conservé. |
| Braise | GO avec réserve | Lueur orange et volutes identifiables à 120 px ; le pied reste doux et ce n'est pas un lit de charbons géométrique. |
| Fumée froide | GO avec réserve | Nappe basse distincte du Panache ; les reliefs de fumée restent très doux. |
| Panache | GO avec réserve | Colonne verticale étroite, pied et tête dans le cadre ; finesse et contraste du corps restent faibles à 120 px. |

G4 reste ouvert pour les réserves de Torche/Foyer et pour une comparaison de rendu à grille différente dans un lot ultérieur. Aucun verdict « six effets prêts production » n'est prononcé. Le raccord conserve le fondu des quatre dernières cases vers les premières : il s'agit d'une boucle visuelle, pas d'une simulation périodique prouvée.

Les posters, atlases et sidecar sont remplacés ensemble dans `public/effect-library/`. Leur identité de capture est celle du build ci-dessus ; le build de livraison après installation possède une identité différente parce que les médias font partie des entrées de provenance. Copies antérieures, candidats rejetés, revue et rollback : `artifacts/effect-refinement-2026-10-01/`. Les captures intermédiaires et finales restent sous `artifacts/quality-2026-09-19/photoshoots/` ; le nom historique du dossier ne change pas leurs dates ou identités enregistrées.

Validation commune finale : `validate:project`, `typecheck` (aussi exécuté pendant les captures), `desktop:build`, `build-provenance:check`, script de réception des exports et import Blender PASS. Build après installation `32b7d14242ff4f0fe56dbcd5d05926e5e2833b855897320e2f5ef37c1d2b7af5`, sorties `a8d79a1003e73b77872b5a221a985d68bafd79482bf7f00c4458ab09495ef42b`. La nouvelle identité ne recertifie pas les anciennes campagnes de performance. Avertissement Vite sur les chunks conservé. Aucun composant React n'est modifié dans ce lot ; React Doctor n'est pas relancé. Safe 5×, matrice 8×2, Windows/NVIDIA, annulation en plein export et rendu d'animation dans le destinataire restent non exécutés.

## Hors de cette proposition

Le relais demandé le 1er octobre est décrit dans [Contre revue du rendu pour Grok](RELAIS_GROK_RENDU_2026_10_01.md) : dossier autonome d’images, séquences brutes, exports composés et code, avec première passe indépendante avant les anciens verdicts. Cette préparation ne constitue pas une nouvelle correction de rendu ni un retour de Grok ; les recommandations externes restent à recevoir.

Nouvelle identité visuelle, graphe nodal général, export VDB, plusieurs solides mobiles, couplage bidirectionnel et parité Fire-X : aucun n’est nécessaire pour les premiers lots. Leur opportunité pourra être réévaluée après les mesures d’usage. Ne pas les glisser dans une tâche de polish.

Aucun envoi à Grok ni publication externe n’a été effectué.
