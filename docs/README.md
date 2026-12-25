# Documentation Flame Lab

Point d'entrée documentaire du dépôt. Le [README racine](../README.md) décrit
le lancement Portly et les commandes courantes. La refonte Flame Core v2 est
l’unique produit depuis C34 ; le legacy reste consultable au tag
[legacy-final](https://github.com/JLG-WOCFR-DEV/Flame-Lab/tree/legacy-final).

## Refonte

- **[Feuille de route](refonte/ROADMAP.md)** — la seule à suivre : lots à juger, cinq prochains lots dans l'ordre, pistes en réserve. Les plans datés ci-dessous sont archivés.
- [Faire mieux que FireyJS](refonte/PLAN_FACE_A_FIREYJS_2026_12_22.md) — comparaison avec le concurrent et nouvel ordre de travail : bois et braises, flammes en nappes, décor de nuit, foyer en accueil.
- [Roadmap Flame Lab du 20 décembre 2026](refonte/ROADMAP_FLAME_LAB_2026_12_20.md) — foyer, création, rendu, cinq profils de performance, refactoring, évaluation de Rattle et dix premiers jours proposés.
- [Feuille de route pour Neon · Foyer interactif et échange avec Particles](refonte/ROADMAP_NEON_FOYER_2026_12_14.md) — remise en état F00, essai F01, lots proposés C169 à C177, critères de validation et décision de fusion.
- [Bilan au 25 novembre 2026 et pistes tirées d'EmberGen](refonte/BILAN_EMBERGEN_2026_11_25.md) — état de l'image, comparaison, six lots proposés (C75 à C80), décisions attendues.
- [Bilan de l'app et des bugs pour Claude au 28 octobre 2026](refonte/BILAN_POUR_CLAUDE_2026_10_28.md) — état C58/C59, défaut de lifecycle reproduit, blocages et ordre de reprise.
- [Bilan et architecture cible Flame Core v2](refonte/BILAN_ET_REFONTE_2026_10_17.md), complété par les [qualifications consolidées (§7)](refonte/BILAN_ET_REFONTE_2026_10_17.md#7-qualification-du-19-octobre-vague-6-et-c25).
- [Briefs des lots et conditions de bascule](refonte/CODEX_BRIEFS.md).
- [Façade du cœur](../src/core/FlameCore.ts), [recettes](../src/core/presets.ts) et [qualité adaptative](../src/core/quality.ts).
- [Solveur TSL](../src/core/sim/FlameSolver.ts), [miroir CPU du modèle visuel](../src/core/sim/combustion.ts) et [multigrille de référence](../src/core/sim/multigrid.ts).
- [Rendu volumique](../src/core/render/FlameVolumeRenderer.ts) et [miroir CPU de l'émission visuelle](../src/core/render/flameShading.ts).
- [Outils visuels](../src/core/tools.ts), [obstacles statiques](../src/core/obstacles/README.md) et [persistance, partage, photo](../src/core/persistence/README.md).
- [Studio par défaut](../index.html), [banc `core.html`](../core.html) et [alias de partage `next.html`](../next.html).
- [Bascule C8 et vérifications](refonte/journal/C8.md).

Le studio `/` est le défaut ; le banc sert aux mesures ponctuelles.
Version active **0.7.0-alpha.1** depuis le 19 octobre 2026, après accord
utilisateur ([C26](refonte/journal/C26.md)).
La [PR #1](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/1) est fusionnée depuis
le 18 octobre (état vérifié le 19 octobre, contrairement au brief C19).
La [PR #2](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/2) est **fusionnée**
depuis le 20 octobre à 06:41:02 UTC (`b9aed89`), sur accord de l’utilisateur.

Un seul renderer/device par page, aucune ressource GPU dans le state React,
aucun readback dans la boucle de frame et `dispose()` idempotent : voir les
[invariants et périmètres des lots](refonte/CODEX_BRIEFS.md).

## Journaux des lots

Au 11 novembre, `refonte/p0-socle` intègre C1–C32, C34, C37–C63, C66–C68, C72, C73 et
R1–R8 ([état machine](../project-status.json)). C1–C28 et R1–R8 étaient intégrés
au 20 octobre ; C1–C18 et R1–R8 formaient la base de C19. Chaque ligne conserve
la portée vérifiée dans son lot ; les qualifications ultérieures sont au §7 du bilan.
Les lots sans journal dédié renvoient à une [synthèse rétrospective sourcée](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md),
avec leurs rapports finaux locaux et leurs commits de fusion.

- [C1](refonte/journal/C1.md) — Préchauffage, aperçu et qualité adaptative : livré ; démarrage simulé froid <2 s et p95 non garantis.
- [C2](refonte/journal/C2.md) — Six recettes visuelles : livrées, planches relues ; accord utilisateur ultérieur consigné dans C8.
- [C3](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c3) — Studio React : livré, contrôles CPU/navigateur et build multipage déclarés PASS ; tactile réel non vérifié.
- [C4](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c4) — Outils visuels et sessions temporelles : livrés, CPU/typage PASS ; GPU non vérifié dans le lot.
- [C5](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c5) — Obstacles statiques en Worker : livrés, tests et démonstration GLB PASS ; pénétration GPU quantitative non vérifiée.
- [C6](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c6) — Document v1, autosave, partage et photo : livrés, CPU et essais navigateur PASS ; raccord produit ultérieur C9.
- [C7](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c7) — Documentation et alias npm : livrés, documentation/validation PASS ; aucun essai GPU.
- [C8](refonte/journal/C8.md) — Bascule du studio par défaut : livrée après accord utilisateur ; builds, captures et parcours Electron PASS.
- [C9](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c9) — Intégration persistance/photo/cadrage et explosion : livrée, parcours navigateur PASS ; performance non mesurée.
- [C10](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c10) — Son du studio : livré, tests et parcours Chrome PASS ; timbre subjectif non vérifié.
- [C11](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c11) — Scènes décorées : livrées, parcours WebGPU PASS ; contact fumée/plafond non confirmé dans le lot.
- [C12](refonte/journal/C12.md) — Baseline six recettes S/M/L : campagne valide ; objectifs M non atteints sur toute la matrice.
- [C13](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#c13) — Hotte et conduit : livrés, fumée observée en S/M ; performance non mesurée.
- [C14](refonte/journal/C14.md) — Stabilité temporelle : second essai livré et contrôlé ; grain réduit, cadence complète non mesurée.
- [C15](refonte/journal/C15.md) — Aperçu animé au démarrage : livré, cible visuelle <2 s observée ; simulation <2 s non garantie.
- [C16](refonte/journal/C16.md) — Buffers CPU réutilisés : livré ; zéro allocation global non acquis, gain causal du p95 non démontré.
- [C17](refonte/journal/C17.md) — Diagnostic GPU et défaut Bois à l’échelle 0,5 : livrés ; seuil atteint dans les deux fenêtres finales Bois, pas de garantie globale.
- [C18](refonte/journal/C18.md) — Saut d’espace vide : livré ; performance et fidélité contrôlées sur trois recettes M à qualité figée.
- [C19](refonte/journal/C19.md) — Consolidation documentaire C1–C18/R1–R8 : livrée, contrôles verts ; aucune nouvelle mesure GPU.
- [C20](refonte/journal/C20.md) — Premier lancement et tactile : livrés, choix initial S/M et parcours Chrome mobile émulé PASS ; appareil mobile réel non vérifié.
- [C21](refonte/journal/C21.md) — Matrice du studio adaptatif : qualifiée, six recettes M, 48/48 fenêtres et scénarios d’interaction PASS sur le Mac M4 partagé.
- [C22](refonte/journal/C22.md) — Détection image de la flamme simulée : qualifiée avant C25, 72/72 sous 2 s selon le masque 20 % ; ne désigne pas le tout premier pixel lumineux.
- [C23](refonte/journal/C23.md) — Planche Bougie M/L, Bois et Torche : livrée et inspectée ; jugement utilisateur clos après C25, sans verdict artistique déduit des indicateurs.
- [C24](refonte/journal/C24.md) — Liens profonds et menus Electron natif : qualifiés en développement, 19/19 cas PASS ; LaunchServices et app empaquetée signée non vérifiés.
- [C25](refonte/journal/C25.md) — Retouche de Bois/Torche : rendu accepté par l’utilisateur, fluidité remesurée PASS ; délai C22 de Bois dépassé à cette étape, repris par C27.
- [C26](refonte/journal/C26.md) — Version 0.7.0-alpha.1 : active après accord utilisateur ; contrôles PASS, preuves et formats historiques conservés.
- [C27](refonte/journal/C27.md) — Prise du feu de Bois : livrée, 12/12 sous 2 s selon C22 et 4/4 fenêtres studio PASS ; nouvelle planche non rejugée par l’utilisateur.
- [C28](refonte/journal/C28.md) — Navigateurs macOS : Edge/WebKit Playwright qualifiés pour démarrage, rendu et fluidité sur trois recettes M, réserves sur le délai de Bois ; Firefox/Safari réel non qualifiés ; message sans WebGPU PASS.
- [R1](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r1) — Reset en pause et tests app dans la validation : corrigés, régression CPU PASS ; navigateur non exécuté.
- [R2](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r2) — Pause conservée après reconstruction/réessai : corrigée, tests PASS ; WebGPU natif non vérifié.
- [R3](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r3) — Simulation figée avec rendu actif en pause : corrigée, tests PASS ; navigateur non exécuté.
- [R4](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r4) — Liens profonds `flame-lab://` : livrés, smoke Electron PASS ; ouverture système de l’app empaquetée non vérifiée.
- [R5](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r5) — Query stricte des partages : corrigée, routage simulé PASS ; Electron natif non lancé.
- [R6](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r6) — Recette/réglages/caméra conservés en quittant une scène : corrigés, régression PASS ; navigateur non exécuté.
- [R7](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r7) — Alias, logo et banc sous CSP Electron : corrigés, build et navigation Electron PASS.
- [R8](refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r8) — Liens profonds en développement : corrigés, routage simulé PASS ; Electron natif non lancé.

- [C30](refonte/journal/C30.md) — Accessibilité du studio.
- [C31](refonte/journal/C31.md) — Paquet macOS et LaunchServices.
- [C32](refonte/journal/C32.md) — Chargement initial différé.
- [C34](refonte/journal/C34.md) — Dépôt limité à Flame Core v2, fermeture et retrait legacy.

### Banc des recettes et portage Rust/wasm (C37–C58)

TSL reste le moteur par défaut à chaque lot ; wasm ne s'active qu'avec
`?engine=wasm`. Les ratios GPU valent pour le Mac M4 partagé et la version de
Chrome indiquée dans chaque journal.

- [C37](refonte/journal/C37.md) — Banc de non-régression des six recettes : six références, contrôle indépendant 6/6 et contrôle négatif C25 détecté ; aucun changement du cœur.
- [C38](refonte/journal/C38.md) — Essai S1 du cœur Rust/WGSL, natif et web : réalisé ; porte S1 non franchie sur le premier démarrage web observé.
- [C39](refonte/journal/C39.md) — Essai S2, GPUI contre eframe : GPUI retenu pour un futur shell natif sur ce Mac ; prototype synthétique, hors workspace principal.
- [C40](refonte/journal/C40.md) — Fondation native du solveur visuel et miroirs CPU : livrée, dispatches comparés à la référence TS.
- [C41](refonte/journal/C41.md) — Rendu complet en WGSL : livré, `rust:check` et `rust:render:gpu` PASS sur six recettes.
- [C42](refonte/journal/C42.md) — Passe de scène et décors natifs, adaptateur glTF : livrés sans second device.
- [C43](refonte/journal/C43.md) — Façade wasm dans le studio derrière `?engine=wasm` : livrée, parcours navigateur PASS en mode wasm.
- [C44](refonte/journal/C44.md) — Parité et mesures du cœur Rust : porte de bascule **en échec** (parité 2/6, GPU Bois 1,038).
- [C45](refonte/journal/C45.md) — Banc et trace GPU des deux moteurs : identité du moteur instancié vérifiée avant capture.
- [C46](refonte/journal/C46.md) — Profondeur de scène TSL échantillonnée en coordonnées écran : découpes horizontales de fumée corrigées, références renouvelées.
- [C47](refonte/journal/C47.md) — Parité par ensembles pour Bois, Torche et Brasier : PASS ; tolérances C44 inchangées.
- [C48](refonte/journal/C48.md) — Stabilisateurs de simulation évalués par ensembles : candidat A retenu, non appliqué dans ce lot.
- [C49](refonte/journal/C49.md) — Porte de vorticité A appliquée au Bois : croissance tardive corrigée, références renouvelées.
- [C50](refonte/journal/C50.md) — Critère de parité amendé par l'utilisateur : parité PASS ; GPU mesuré sous charge en échec (Bois 1,056, Brasier 1,034).
- [C51](refonte/journal/C51.md) — Raymarch WGSL borné à la boîte projetée, image identique au bit près : GPU 4/6, en échec (Bois 1,042, Brasier 1,039).
- [C52](refonte/journal/C52.md) — Combustible solide sur une cabane en rondins (TSL seul) : la cabane brûle de proche en proche, six recettes identiques au bit près ; look non jugé.
- [C53](refonte/journal/C53.md) — Érosion du bois et effondrements discrets de la cabane (TSL seul) : quatre chutes en cascade décidées sur le GPU, tick conforme au miroir CPU ; look non jugé.
- [C54](refonte/journal/C54.md) — Profil isolé des passes de rendu dans Chrome : les passes isolées n'expliquent pas l'écart de l'image complète.
- [C55](refonte/journal/C55.md) — Bûches du Feu de bois modélisées dans Blender : contrôle final 6/6 PASS ; deux variantes d'image Chrome 156 inexpliquées.
- [C56](refonte/journal/C56.md) — Profil de l'image complète et modes de soumission wasm : aucun gain robuste ; `base` reste le mode normal.
- [C57](refonte/journal/C57.md) — Occupation et provenance du champ : pas d'explication cohérente ; retours du temps simulé wasm à zéro consignés.
- [C58](refonte/journal/C58.md) — Porte de calme tenue, porte GPU C44 vivante : **en échec 2/6** (Bois 1,064, Torche 1,050, Brasier 1,074, Lance 1,032).
- [C59](refonte/journal/C59.md) — Porte C44 vivante sur l'arbre C51 sous Chrome 156 : code hors de cause (arbres à 0,022 près), **en échec 5/6** (Brasier 1,034 et 1,040), hausse de C58 non reproduite, état de la machine ±0,075.
- [C60](refonte/journal/C60.md) — Flamme 2D Planar2D restaurée du legacy dans `flamme2d.html`, sélecteur 3D / 2D au studio et entrée du menu Electron ; cœur v2 inchangé.
- [C61](refonte/journal/C61.md) — Occupation GPU dans la porte de calme et bras comparables : occupation avant page sans lien avec le temps, `--hold-gpu` non ajouté ; trois campagnes, Brasier 1,034, 1,033 et 1,025, campagne 1 non comparable, **pas de verdict**.
- [C62](refonte/journal/C62.md) — Partition, lecteur et recette `festival` (TSL seul) : ouverture jouée, six recettes inchangées, look non jugé.
- [C63](refonte/journal/C63.md) — Bolas, lances et délais de montée : tableaux Bolas et Lances joués, avances mesurées par effet, six recettes inchangées au bit près, look non jugé.
- [C66](refonte/journal/C66.md) — Lance-flammes porté et recette `couloir` : vue subjective, jet froid allumé à la veilleuse, portée 3,6 m en M ; `recipes:check` non reproductible sous Chrome 157 (base comprise), neutralité par construction seulement ; look non jugé.
- [C67](refonte/journal/C67.md) — Grimoire : six sorts faits de brosses, joués par l'API (`castSpell`) ; `recipes:check` 6/6 deux fois, images identiques à C72 ; look non jugé.
- [C68](refonte/journal/C68.md) — Gestes, studio et recette `arene` : six sorts lancés au geste et aux touches 1 à 6 (grimoire ouvert), panneau Grimoire, tracé en surimpression DOM ; reconnaissance 99,6 % sur tracés synthétiques ; `recipes:check` 6/6 deux fois, images identiques à C72 ; boule non chargée en puissance (API hors périmètre) ; look non jugé.
- [C72](refonte/journal/C72.md) — Banc d'images reproductible : séquence de jitter relancée à chaque réinitialisation, 72 images identiques sur sept passages, références refaites sous Chrome 157.
- [C73](refonte/journal/C73.md) — Sorts en simples boutons, sélecteur de recettes réduit : plus de gestes, un nouveau sort remplace le plus ancien au lieu d'être refusé, recettes et scènes derrière un seul bouton.
- [C74](refonte/journal/C74.md) — Prototype de développement : brasero 3D, palette mobile à la souris, obstacle analytique TSL et miroirs CPU ; interactions et champs vérifiés dans Chrome/WebGPU. Hors studio et paquet Electron.
- [C75](refonte/journal/C75.md) — Fumée éclairée par le feu et bords de domaine fondus au rendu, neutres par défaut, réglés dans neuf recettes avec un halo réduit ; références refaites. Moteur TSL seul.
- [C76](refonte/journal/C76.md) — Netteté sous-voxel de la chaleur et de la suie au rendu, neutre par défaut, gain 1 dans huit recettes et 0,5 au Brasier ; anciennes scènes lues sans lueur, fondu ni netteté ; références refaites. Moteur TSL seul.
- [C78](refonte/journal/C78.md) — Cinq réglages simples autour des valeurs de chaque recette, avec reprise des ajustements sauvegardés et accès au tiroir Expert.
- [C79](refonte/journal/C79.md) — Planche d'images en boucle (branche de lot, non fusionnée) : bouton « Planche », horloge d'export qui suspend la boucle, cible RGBA du feu seul (halo compris) bâtie sur la même somme HDR que l'image ordinaire, alpha visuel `max(suie, lumière affichée)`, fondu de boucle en HDR linéaire prémultiplié ; reprise du 26/11 (perte du device, valeurs figées, cadrage « Feu entier ») ; réunie avec C77 dans `t3/integrate-c77-c79-embers` (braises dans la planche, non fusionnée) ; look non jugé.

### Lots non intégrés

À ne pas présenter comme des fonctionnalités manquantes à réactiver
automatiquement. Les briefs sont dans [CODEX_BRIEFS](refonte/CODEX_BRIEFS.md).

- C33 — Couplage feu + eau sur un même GPU : abandonné.
- C35 — CI GitHub Actions : annulé le 24 octobre, les contrôles restent locaux.
- C36 — Tests navigateur unifiés (`npm run e2e`) : brief, non livré.
- C64 — Festival pyrotechnique : spectacle complet et lecture dans le studio : brief, non lancé.
- C65 — Essai de three r188dev : journal sur `refonte/C65`, non fusionné ; aucun gain mesuré, reprise à la publication de r188.
- [C77](refonte/journal/C77.md) — Braises (TSL seul) : particules en ping-pong qui suivent le gaz, dessinées dans une passe HDR dédiée et ajoutées avant le halo par la couture `extraRadiance` ; Cabane et palette activées, Bois dans un commit séparé ; six recettes identiques au bit près à débit nul ; branche du lot, non fusionnée, réunie avec C79 (sans le Bois) dans `t3/integrate-c77-c79-embers` ; braises du Bois activées après C75/C76 dans `t3/integrate-c75-c77-render` (références refaites, Bois seul changé), look non jugé.
- [C80](refonte/journal/C80.md) — Profil des sources de combustible dans le Brasier, retrait irrégulier du bord et gradient horizontal d'émission. Neutralité vérifiée bit à bit, interaction avec C81 testée sur CPU et dans Chrome.
- [C81](refonte/journal/C81.md) — Combustion limitée par l'oxygène et suie de zone riche (TSL seul) : déficit dans `velocity.w`, variantes choisies en TypeScript, éteintes à demande nulle (72/72 images identiques au bit près, deux passages) ; aucune recette activée, le modèle sans mélange rapetisse flamme et fumée ; boîte fermée étouffée sur CPU, pas dans le navigateur (transport non conservatif près des parois) ; branche du lot, non fusionnée.
- [C81b et C82](refonte/journal/C82.md) — Flux de déficit borné en boîte fermée, essai ventilé, neutralité des recettes et cadence Chrome des cinq profils du studio.
- [C83](refonte/journal/C83.md) — Budget GPU par passe des profils, corrigé après relecture (union des plages, champ rejoué, A/B puis B/A) : la seconde octave de détail coûte 54 à 61 % de la marche (champ immobile hors fenêtre, deuxième relecture) ; Détaillé à une octave ; Ultra à 128 pas et deux octaves tant que la cadence tient, repli d'octave par le gouverneur avant toute baisse de résolution ; gouverneur proportionnel qui revient au niveau tenu ; écarts d'image mesurés (dix fois plus grands en gros plan), look non jugé ; Équilibré 72/72 identique ; cadences headless (réf. et tête) avec échelle, pas et octaves finales ; branche du lot, non fusionnée.
- [C84](refonte/journal/C84.md) — Palette manipulable dans le studio TSL, reconstruction sur le même device et comparaison de champs WebGPU.
- [C86](refonte/journal/C86.md) — Coût et netteté du Brasier à 96 pas en Détaillé et Ultra.
- [C87](refonte/journal/C87.md) — Adaptation du Brasier à la cadence de rafraîchissement en Détaillé et Ultra.
- [C88](refonte/journal/C88.md) — Calcul de pression du Brasier sans obstacle en grille M.
- [C89](refonte/journal/C89.md) — Zoom et déflecteur de la flamme 2D.
- [C90](refonte/journal/C90.md) — Netteté à fort zoom, limites du domaine et effets du studio.
- [C91](refonte/journal/C91.md) — Chauffe progressive et refroidissement de la palette.
- [C92](refonte/journal/C92.md) — Extinction du foyer et vapeur de trempe.
- [C93](refonte/journal/C93.md) — Arrosage local du brasier.
- [C94](refonte/journal/C94.md) — Vapeur au contact du foyer arrosé.
- [C95](refonte/journal/C95.md) — Ruissellement sur la palette.
- [C96](refonte/journal/C96.md) — Braises sous la cendre et reprise au soufflet.
- [C97](refonte/journal/C97.md) — Conduction dans une barre de métal.
- [C98](refonte/journal/C98.md) — Arrosoir et domaine du brasier.
- [C126](refonte/journal/C126.md) — Distorsion de chaleur : l’air chaud simulé dévie ce qu’on voit à travers lui, en Détaillé et Ultra.
- [C127](refonte/journal/C127.md) — Coût de la seconde octave du bruit de détail : la lecture du volume 64³ sortait du cache de textures ; Détaillé et Ultra lisent le même bruit dans ses treillis (8³ et 16³), deux octaves pour moins que l’ancienne octave unique ; Détaillé retrouve ses deux octaves.
- [C128](refonte/journal/C128.md) — Bissection du Brasier C37, recalage à 3,6 m, nouvelle référence et contrôle CPU du domaine et du cadrage.
- [C131](refonte/journal/C131.md) — Protocole commun C130 à trois bras et vrai Bois natif dans GPUI : raccord fait (même `MTLDevice`, aucune copie CPU) ; cadence native non mesurée (session verrouillée) ; web headless 60 i/s, GPU inconclusif ; recommandation B sous condition.
- [C133](refonte/journal/C133.md) — Corpus portable de 102 scènes v1 (admises, anciennes, neutres, modifiées, corrompues, liens, autosaves) rejoué par le lecteur du studio, contrat du futur lecteur Rust.
- [C134](refonte/journal/C134.md) — Pyro-VJ : bouton et touche J, le micro ou une piste locale pilote vent, rafales, lance-flammes, souffle et explosion du studio en TSL et Basique ; aucun shader ni champ de scène ; micro réel et dosage au jugement de l’utilisateur.
- [C135](refonte/journal/C135.md) — Réintégration de C130/C131 sur le socle de décembre avec wgpu 30.0.2. Binaire macOS arm64 compilé, mesure de présentation en attente de C132.
- [C136](refonte/journal/C136.md) — Lueur du feu sur la fumée, atténuation volumique, fondu des faces ouvertes et netteté sous-voxel portés en Rust/WGSL ; six recettes C37 sous les seuils face au TSL actuel (erreur, énergie, placement de la flamme) ; wasm gelé inchangé ; porte C132 reportée.
- [C137](refonte/journal/C137.md) — Braises C77 portées en Rust/WGSL sur le Bois : 128 emplacements, occlusion et export alpha ; porte d'image avec points chauds préenregistrés, confirmée à 2 s et 8 s, bras coupé rejeté ; porte C132 reportée.
- [C138](refonte/journal/C138.md) — Décor éclairé par le champ d'émission RVB du feu en Rust/WGSL, hors domaine compris ; `FLAME_DECOR_LIGHT=point` rend le témoin C136 à l'octet ; porte d'image Bois/Pièce/Brasier avec corrélation signée et cinq contre-témoins par scène (critère ajouté après capture) ; mode champ conservé au changement de recette ; look non jugé.
- [C139](refonte/journal/C139.md) — Distorsion de chaleur C126 portée en Rust/WGSL (Détaillé/Ultra, `FLAME_NATIVE_HEAT_HAZE=on|off`, mouvement réduit respecté) ; porte d'image par erreur signée relative ≤ 0,25 avec témoins inversé et nul ; à la fusion, le composite hazé lit l'image HDR des braises C137 et se relie quand les braises changent ; look non jugé.
- [C140](refonte/journal/C140.md) — Solveur C80–C105 porté en Rust/WGSL (oxygène, suie riche, parois fermées, rafales, profil de nappe du Brasier) avec miroirs CPU ; réaction neutre identique à l'octet au chemin gelé sur cinq recettes, 11/13 images natives dans les tolérances C44 ; wasm inchangé ; porte C132 reportée.
- [C141](refonte/journal/C141.md) — Premier jalon : Cabane C52/C53 en Rust/WGSL (stock de bois, pyrolyse, érosion, appuis et effondrements décidés sur GPU, miroir CPU = TS) ; C44 Cabane 6/6 sur le socle C136–C140 avec décor éclairé par champ et braises C77 de la Cabane ; liaison du décor reconstruite après remplacement des objets ; second jalon C141b (Brasier interactif : palette mobile, conduction, arrosage, trempe, vapeur, soufflet, braises sous la cendre) aligné sur le TSL passe par passe, pas 331 et 465 identiques à l'octet à entrées communes ; C44 5/5 avec le pas 465 jugé recalé tous les 60 pas (décision de l'utilisateur du 02/12, divergence d'un octet dès le pas 1 attribuée à la compilation des shaders, mesure libre publiée comme limite connue) ; look non jugé.
- [C142](refonte/journal/C142.md) — Profils natifs Fluide/Équilibré/Détaillé/Ultra vérifiés contre la table TS, gouverneur pur (`Core::govern`, 376 décisions identiques au TS), seconde octave en treillis C127 gouvernée, temporel sans fantôme, Basique natif sans solveur (miroir bit à bit du Canvas, décor, parité Canvas 6/6 aux seuils choisis après mesure, 51 commandes sans panique) ; coût mesuré en essai sur le M4 à 256 × 192 seulement (Basique 0,06–0,16 ms, Fluide 2,0–2,5 ms GPU), aucune cadence annoncée (C132 reporté) ; C142g rétablit la diffusion multiple de la fumée et corrige l’arrondi de la réaction sphérique en grille L ; C142h aligne les miroirs CPU. C44 Détaillé passe à 6/6 à champs injectés et 5/6 en trajectoire libre, avec Bois à 2 s encore ouvert.
- [C143](refonte/journal/C143.md) — Lecture et écriture v1 en Rust, reprise des fichiers dans le shell GPUI et parité du corpus C133.
- [C144](refonte/journal/C144.md) — Catalogue natif, partition du Festival, lance portée du Couloir, six sorts de l’Arène et reprojection temporelle native. C140 passe 3/3 pour le Festival, 3/3 pour le Couloir et 2/3 pour l’Arène. Au pas 10 de l’Arène, l’aire chaude est à −5,27 % pour un seuil de 5 %. C144d5 a montré que cet écart persiste avec la reprojection active.
- C145 — [a · Réglages du studio GPUI](refonte/journal/C145.md#a--réglages-du-studio-gpui), [b · Outils, palette et vent](refonte/journal/C145.md#b--outils-palette-et-vent), [c · Spectacle, Pyro-VJ et son du feu](refonte/journal/C145.md#c--spectacle-pyro-vj-et-son-du-feu).
- [C146a](refonte/journal/C146.md) — Exports du studio GPUI natif. Photo PNG, clip à 30 images/s et planche en boucle avec alpha.
- [C149a](refonte/journal/C149.md) — Liste GPU native de briques 8³ sur option. La marche 4³ reste active après mesure sur M4 et comparaison C37 des six recettes. C149b (solveur scalaire par briques, identique à l’octet) n’apporte aucun gain mesurable sur M4 et reste hors du socle.
- [C150a](refonte/journal/C150.md) — Détail de flamme transporté par le fluide, sur branche : cohérence +2,6 % sur Bois, −4 % sur Brasier pour 1 à 2,6 ms ; non fusionné, mouvement à juger.
- [C151a](refonte/journal/C151.md) — Irradiance RGB et auto-ombres de la fumée, sur option dans les profils natifs Détaillé et Ultra.
- [C152a](refonte/journal/C152.md) — Palettes natives par foyer, transport et mélange des couleurs, lumière reçue par la paroi et mesures sur Apple M4.
- [C153a](refonte/journal/C153.md) — Régimes locaux bleu et corps noir en natif, miroir CPU, comparaison Metal et planche de trois recettes.
- [C156](refonte/journal/C156.md) — Format de scène v2 pour enregistrer les positions des foyers et des obstacles. La manipulation 3D relève de C156b.
- [C158a](refonte/journal/C158.md) — Vitesse de simulation du studio GPUI de 0,02× à 4×. Le replay de cinq secondes reste à réaliser.
- [C166](refonte/journal/C166.md) — Rejet commun des clés JSON dupliquées et protection des enveloppes de sauvegarde hors taille.
- [C167](refonte/journal/C167.md) — Prototype : bruit de détail porté par l'écoulement local (flowmap à deux phases), derrière `?detailFlow=on`, éteint par défaut.
- [C168](refonte/journal/C168.md) — Équilibré lit le bruit de détail dans les treillis : marche −45 à −65 %, recettes C37 inchangées à 1/255 près.
- [F00](refonte/journal/F00.md) — Base remise en état : Clippy 1.100.1, références C37 de Bois et Torche refaites sous Three.js r188.
- [F01](refonte/journal/F01.md) — Essai de la feuille de papier jetée au feu (`?papier=on`), conservée par l’utilisateur après deux itérations.
- [C169](refonte/journal/C169.md) — C169.0 : point de départ du studio figé sous horloge contrôlée ; sauts d’image de 39 px (bureau) et 67 px (mobile) à l’avis de noyade ; nettoyage léger : sauts à 0 px, inspecteur fermé au choix d’un outil.
- [C170](refonte/journal/C170.md) — l’arrosoir vise la surface dessinée : empreinte de la dose avant appui, 0 px entre pointeur et point visé, croix et aucun versement sans surface ; C170.3 : arc depuis un bec visible coupé au premier contact, gouttes arrêtées au contact, bec retenu par l’utilisateur, `?jet=arrosoir` en repli ; au doigt, l’empreinte se montre 220 ms avant l’eau et un second doigt annule.
- [C171](refonte/journal/C171.md) — faire brûler la bûche que l’on voit ; C171.0 : en grille M une bûche fait 9 cellules de diamètre et 56 de long, mais les bûches 0 et 1 partagent 21 % de leurs cellules au croisement et l’écorce dessinée dépasse le solide d’une cellule : champ local par bûche retenu ; C171.1–2 : `?foyer=temoin`, une bûche froide au modèle C55 amorcée 8 s puis brûlant seule sur son stock de bois, épuisement de surface vers 240 s ; C171.3 : grille d'humidité par bûche lue par le matériau et la pyrolyse GPU, la zone mouillée ne libère plus rien, mais la brosse d'eau de C170 éteint aussi le reste du feu et la tache ne se voit pas ; C171.3b : sur le foyer, l'eau ne refroidit que 35 % du rayon (le reste de la bûche garde 86 % de son débit) et la tache prend un reflet froid lisible ; C171.4 : écorce brunie, fissures rougeoyantes, charbon noir et cendre lus dans le champ de bois, réserve de braises qui survit aux flammes (`charCooling`), `?foyer=temoin-chaud` préchauffé 45 s ; C171.5 : les trois bûches brûlent sur leur seul bois, du croisement vers les bouts puis en braises, bouton « Bûches qui se consument » du panneau Ambiance (`?foyer=buches`).
- [C178](refonte/journal/C178.md) — « Fumée sculptée », par défaut sur Fumée et Explosion (`?fumee=on|off`, bouton du panneau Ambiance) : contre-jour froid, ambiante occultée, bords effilochés ; idées relevées dans OpenEmber, aucun code repris.
- [C181](refonte/journal/C181.md) — Inventaire des 13 recettes × 3 moteurs, réconciliation de `project-status.json`, métriques de vitesse simulée/qualité effective, latence de geste et base M4 (24 fenêtres budget GPU + 20 fenêtres profils 40 s).
- [C182](refonte/journal/C182.md) — Témoin d'observation de fumée froide, 4 contre-exemples unitaires (32/32), surveillance des recettes hors C37 et relecture temporelle 2 s fixe + 2 s orbite sur Fumée et Bois.
- [C183](refonte/journal/C183.md) — C183a : 5 contrats CPU vérifiables inspirés de Rattle avec contre-exemples de mutation intégrés à `core:check`, verdict Rattle et bilan d’étape A (objectifs recalibrés et machines manquantes).
- [C187](refonte/journal/C187.md) — écorce, charbon, lit de braises et cercle de pierres du foyer expérimental, avec le coût mesuré.
- [C188](refonte/journal/C188.md) — cause du grain des flammes, gaz du bois étalé et feu dessiné en nappes minces, avec la combustion et le coût mesurés.
- [C201](refonte/journal/C201.md) — clairière de nuit autour du feu, au choix dans Ambiance, dessinée par le code, avec son coût.
- [C202](refonte/journal/C202.md) — bougie en gros plan : cire translucide, bassin qui reflète la flamme, mèche qu’on souffle, qui fume et se rallume.
- [C203](refonte/journal/C203.md) — cabane à sauver : rondins et clairière, brandons, arrosoir, murs qui gardent l’eau, jauge comptée par la carte graphique.
- [C207](refonte/journal/C207.md) — bougie qui fond : bord, bassin et coulures calculés, mèche qui porte la flamme, lumière diffusée dans la cire, fin et bougie neuve.
- [C208](refonte/journal/C208.md) — lumière de la bougie sur une table habitée : ombres douces calculées depuis la flamme simulée, souffle léger qui les fait danser.
- [C209](refonte/journal/C209.md) — effondrement de la cabane : rondins brisés en morceaux, gerbe de braises, cendre, choc sourd, chute de la charpente en fin de partie.
- [C210](refonte/journal/C210.md) — d’après de vraies flammes : douze films de bois qui brûle regardés et mesurés, langues jaunes séparées par du noir aux Bûches, au Feu de bois, au Brasier et à la Cabane.
- [C206](refonte/journal/C206.md) — première visite : programmes graphiques compilés en parallèle et une seule fois ; guide des premiers pas (souffler, bûche, arroser).
- [C172](refonte/journal/C172.md) — les bûches dans la clairière en scène d’accueil : ce que chaque adresse ouvre, choix gardé, temps d’ouverture.
- [C204](refonte/journal/C204.md) — se montrer : lien partagé qui garde décor, météo et rendu, liens de l’accueil admis par l’app de bureau, bande-annonce de 30 s.
- [C211](refonte/journal/C211.md) — quatre gestes refaits : eau qui fait baisser le feu, poudres aux couleurs franches, explosion en boule sans sol blanc, vapeur en lambeaux.
- [C212](refonte/journal/C212.md) — Tornade tressée par deux foyers qui tournent ; Explosion d'une caisse, boule de feu en champignon et planches qui volent.
- [C213](refonte/journal/C213.md) — Allumer le feu soi-même : foyer froid, petit bois, allumette, bois mouillé qui refuse.
- [C214](refonte/journal/C214.md) — L'écran dégagé : trois outils et un menu « Plus », une ligne en bas, sorts de nouveau visibles.
- [C205](refonte/journal/C205.md) — flamme 2D : noms des curseurs lisibles de nouveau, calcul GPU réduit de plus d’un tiers à simulation égale.
- [C176](refonte/journal/C176.md) — souffler sur les braises (C176.3, table corrigée) et ajouter une bûche sans réinitialiser (C176.2) sur le foyer expérimental, plus la lecture des bancs corrigée.
- [C186a](refonte/journal/C186a.md) — Correctif `outil-souffle` (`brush.strength`) et profilage CPU opt-in zéro allocation de `ApproxFlameEngine` (`c186:profile`, 430–545 dégradés/image, verdict `indéterminé` sur M4).
- [Feuille de route C132–C165](refonte/FEUILLE_DE_ROUTE_TOUT_2026_12_02.md) — Studio natif Rust/wgpu dans GPUI et effets visuels, trois vagues.
- [C125](refonte/journal/C125.md) — Le feu éclaire son décor : champ de lumière GPU lu par les matériaux de la scène.
- [C124](refonte/journal/C124.md) — Spectacle en temps simulé.
- [C123](refonte/journal/C123.md) — Annuler et rétablir les réglages du studio.
- [C122](refonte/journal/C122.md) — Quatre préréglages de vent adaptés à la recette.
- [C121](refonte/journal/C121.md) — Variation de l’accalmie sur la flèche bleue.
- [C120](refonte/journal/C120.md) — Variation de durée des rafales sur la flèche bleue.
- [C119](refonte/journal/C119.md) — Variation d’intensité des rafales sur la flèche bleue.
- [C118](refonte/journal/C118.md) — Écart de direction des rafales sur la flèche bleue.
- [C117](refonte/journal/C117.md) — Fréquence des rafales sur la flèche bleue.
- [C116](refonte/journal/C116.md) — Intensité des rafales sur la flèche bleue.
- [C115](refonte/journal/C115.md) — Vent effectif pendant les rafales.
- [C114](refonte/journal/C114.md) — Inclinaison du vent sur la flèche.
- [C113](refonte/journal/C113.md) — Force du vent sur la flèche.
- [C112](refonte/journal/C112.md) — Flèche de direction du vent.
- [C111](refonte/journal/C111.md) — Vent et rafales en direct.
- [C110](refonte/journal/C110.md) — Curseurs de vent, compteur FPS et commandes de lecture.
- [C109](refonte/journal/C109.md) — Outil actif et navigation à la souris.
- [C108](refonte/journal/C108.md) — Réglages des outils dans le document de scène.
- [C107](refonte/journal/C107.md) — Inspection automatique de l’outil actif.
- [C106](refonte/journal/C106.md) — Inspecteur contextuel du studio 3D.
- [C105](refonte/journal/C105.md) — Durées de souffle et d’accalmie variables.
- [C104](refonte/journal/C104.md) — Variation aléatoire des rafales.
- [C103](refonte/journal/C103.md) — Rafales de vent réglables.
- [C102](refonte/journal/C102.md) — Réglage du vent en trois dimensions.
- [C101](refonte/journal/C101.md) — Dimensions fines, diagnostics et menu Exporter.
- [C100](refonte/journal/C100.md) — Largeur, hauteur et profondeur indépendantes.
- [C99](refonte/journal/C99.md) — Taille du domaine réglable dans le studio.
- C69 à C71 — Feu dirigé : maison en bois (C69, C70), seize brosses (C71, optionnel) : brief, non lancé.

Le [bilan du 28 octobre](refonte/BILAN_POUR_CLAUDE_2026_10_28.md) reprend l'état,
les défauts ouverts et l'ordre de reprise.

[C29 — sources et contrôles de cette consolidation documentaire](refonte/journal/C29.md).
Les R6/R7 ci-dessus sont des correctifs de refonte, distincts du couplage causal
historique R6/R7 encore ouvert dans le legacy.

## Validation v2

- `core:check`, `app:check`, `typecheck` : contrôles CPU et typage strict.
- `desktop:check` : protocole, navigation, menus, sandbox et provenance de build.
- `validate:project` : suite v2 complète ; `scope:check` vérifie [la fermeture calculée](refonte/journal/C34-closure.json).
- `rust:check` : export TS, fmt, tests du workspace, Clippy natif et wasm ; les tests GPU en sont exclus.
- `docs:check` : versions, schémas v2, invariants et liens locaux ; preuves ignorées absentes signalées.
- `integrity:write`, `integrity:check` : manifeste SHA-256 des sources.
- Navigateur, Electron natif et paquet sont des campagnes séparées : [README](../README.md).

Le [changelog](../CHANGELOG.md), les [notices](../THIRD_PARTY_NOTICES.md) et
[l’état machine](../project-status.json) suivent v2. Les journaux anciens restent
datés ; leurs liens vers des fichiers retirés visent `legacy-final`.
