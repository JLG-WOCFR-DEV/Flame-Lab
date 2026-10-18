# Filtre léger R2 — option manuelle, 11 octobre 2026

**Livré en opt-in** dans Rendu → Filtre léger et la palette « Look · Filtre léger ».
Gaussien 0,18, historique temporel et netteté désactivés. Les pas, la résolution
demandée, la politique de qualité, la simulation et les formats sont conservés.
Le rendu par défaut reste inchangé. Le filtre atténue le grain Safe non filtré ;
en Équilibré, il garde plus de détail et de grain que le bilatéral actuel.

## État réellement vérifié

La [piste du décalage de rayon](./ETUDE_GRAIN_JET_R2_2026_10_11.md) reste NO-GO.
L’hypothèse suivante — pas dépensés hors du volume — a été écartée avant tout
run GPU : le mode enregistré est `transmittance`, avec bornage du domaine déjà
actif. Le prototype de segment legacy, écrit puis retiré, n’est pas livré.
Les rapports confirment Safe sans denoise, Équilibré avec bilatéral 0,28.

Le nouveau catalogue du panneau `src/workbench/lookPresets.ts` ajoute l’option
aux trois looks existants. La configuration de référence et les recettes de
la bibliothèque restent **identiques octet par octet** aux sources 2b21.
Son test d’empreinte a initialement refusé un ajout au fichier de référence ;
le catalogue du panneau est séparé, sans modifier le test ni réécrire les
empreintes des aperçus. Seuls ce catalogue, ses deux points d’entrée et la
mise en page des quatre boutons en 2×2 diffèrent dans le runtime.

## Comparaisons de rendu

Sur sources historiques **2b21**, Jet animé Safe/Équilibré à 1/3/8 secondes,
deux fonds, deux graines puis répétition : **312 PNG**, 96 A/A exactes et
douze retours exacts à l’image initiale. Trois champs niveau 0 avant/après et
horloge simulée exacts ; scratch GPU détruit, plafonné à 15,625 Mio. Pilote
Safe à trois secondes : 26 PNG distincts. Aucun readback ajouté au rendu normal.

Variantes : actuel, sans filtre, bilatéral de force 0, gaussien 0,08 et 0,18,
56 pas Safe / 80 Équilibré, puis mêmes pas avec gaussien 0,08. La référence
160 pas / échelle 1 n’est ni un preset promu ni une vérité physique.
Toutes les hausses de budget sont enregistrées explicitement.

À gauche, actuel ; à droite, gaussien 0,18. Crop à 1:1, même volume figé à 3 s.

![Safe : actuel et filtre léger](images/filtre-leger-safe-2026-10-11.png)

![Équilibré : actuel et filtre léger](images/filtre-leger-balanced-2026-10-11.png)

Les trois planches sombres de chaque profil et les deux claires à trois secondes
ont été inspectées. Le bilatéral lisse fortement ; les pas supplémentaires
coûtent davantage et ne retirent pas seuls les stries. Le gaussien retenu est
un compromis manuel, pas une restauration du détail de transport manquant.
Le fond clair reste peu contrasté après tone mapping.

Sur masque fixe et pixels 8 bits, le gaussien 0,18 diminue la Laplacienne
absolue moyenne Safe de 44–53 %. Cette mesure mêle grain et détail réel.
L’écart absolu à la référence dense diminue de 12–23 % en Safe, 37–61 % en
Équilibré ; ce sont des écarts de rendu, sans classement esthétique automatique.

## Coût sur les sources finales

Sources **6d4b**, Chrome 154 visible, Apple/Metal 3 non fallback. Graphe
préchauffé huit frames à chaque préparation, puis trois tours alternés de
30 frames par variante et profil : **360 frames mesurées**. Deux sous-pas
fixes de simulation, éclairage, particules et post-traitement inclus. Champs
finaux identiques entre modes/tours, mémoire Three stable, marqueurs détruits.
Les capacités et temps sont relus aux phases explicites, jamais par frame.

| Profil | Actuel | Filtre léger | Interprétation |
| --- | ---: | ---: | --- |
| Safe | 0,688 ms | 1,396 ms | Surcoût observé |
| Équilibré | 17,033 ms | 16,881 ms | Dispersions recouvrantes, aucun gain retenu |

Médianes des trois moyennes de fenêtres. L’intervalle de timestamps sur une
même queue inclut les espaces de soumission : ce n’est ni un temps GPU actif
pur, ni le FPS natif, ni une SLA. En Safe, le filtre ajoute environ 0,7 ms dans
ce protocole ; il ne devient pas le défaut. La campagne exploratoire 1080 frames
sur 2b21 est conservée séparément ; elle n’est pas transférée au nouveau build.

## Qualification native

Build **64a3/6d4b**. Safe et Équilibré : actuel, filtre, rollback puis viewport
forcé 560 px ; cinq A/A par phase, soit **40 paires et 80 PNG** reçus et relus
indépendamment, plus quatre captures UI. Le filtre change réellement les pixels,
le rollback restitue l’image initiale et le temps reste figé pendant les captures.
Clic, palette au clavier, quatre boutons lisibles en 2×2 et absence de texte
tronqué passent. La production impose 840 px minimum ; le test utilise
explicitement un minimum réduit et vérifie la largeur réelle de 560 px.

La sauvegarde locale est une action explicite. Après reload, le test restaure
explicitement cette sauvegarde, relit les valeurs v8, puis reprend la boucle.
La reprise est vérifiée au-delà de 0,2 s depuis le **temps de la scène enregistrée**,
plutôt que depuis des métriques momentanément indisponibles. Les champs sont
réinitialisés à cette restauration : aucune continuation GPU portable revendiquée.

Le parcours natif complet prises/erreur/resize est rejoué sur ce même build :
vingt autres A/A exactes, refus pendant resize et erreur réelle d’encodage,
still restitué exact, reprise de boucle, ZIP et prises reçus PASS.
Cela donne **60 A/A natifs** sur ce build ; ce ne sont pas les 80 fenêtres R0b.
React Doctor reste **84/100**, trois avertissements préexistants, sans régression.

## Reçus et limites

- Avant étude : `tmp_fb8eadb5`, `validate:project`, exit 0.
- Pilote : `tmp_479d87a4`, exit 0 ; plaques : `tmp_382d83c9`, exit 0.
- Lecteur PNG et coût exploratoire : `tmp_ab795185`, exit 0.
- Lecteur de coût initial `tmp_a3c477e6` refusé : confusion entre le budget final
  de campagne et les budgets par variante. Correction/relecture, contrôle projet
  et Doctor avant : `tmp_cf8ec98f`, exit 0. Les données GPU ne sont pas modifiées.
- Premier ajout au fichier de référence : `tmp_8ddba66c`, refus du test d’empreinte.
  Catalogue séparé : `tmp_d59ca7f9`, projet/types/build/provenance/Doctor, exit 0.
- Nom final et build qualifié : `tmp_f497c6f9`, types/build/provenance/Doctor, exit 0.
- Runs natifs r1/r2/r3 conservés : hypothèses de test erronées sur sauvegarde,
  restauration et disponibilité initiale des métriques. r4 passe avec reprise
  mesurée indirectement ; r5 corrige l’origine de temps. r6 attend la présentation
  UI et mesure la visibilité du bouton. Le code de rendu n’est pas corrigé par ces runs.
- Parcours complet et coût courant : `tmp_72c06c81`, exit 0.
- Native r5 : `tmp_4062d1f6`, exit 0 ; native r6 qualifié : `tmp_d853deda`, exit 0.
- Lecteur indépendant natif : `tmp_f8cabbe8`, exit 0.
- Après modification : `tmp_c2bc74a0`, `validate:project` et
  `build-provenance:check`, exit 0, terminé le 11 octobre à 20:09:50 UTC.

Pas de nouveau solver, de migration, de format ou de shader. Pas de promotion
R2b/R2c/R4a. Torche, autres scènes, cinq profils complets, intégration/export de
cette option, matrice R0b finale et Windows/NVIDIA restent ouverts. R2 et le
mandat complet R0–R7 ne sont pas terminés. Prochaine gate locale : R0b sur le
build figé, en gardant la gate Windows normative distincte.

Build `64a3659359eb8beed00464f592758e15f7e62b85733343dc7c43584aab53ac9c`, runtime `6d4b5b84b5b8d0dee23fb3ba46de00ff96abc2a8ed003b0a088b12b7ca3e6f67` (357 fichiers), sorties `d756bebbcf64e65713c184e07193d2b0124bd57b62759d5fdfae8557595c11cd` (60 fichiers).

`output/playwright/jet-render-quality-2026-10-11/held-r1/report.json` : `281198e8432c9bf92715208f9a040e9c25cacaa24a4fcf5908a0ee56f31cda00`.

`output/playwright/jet-render-quality-2026-10-11/held-r1/review.json` : `1de7aa380712e612fb89c3d2b58ac8fc1dd10631566631fce308751bdbaa80a2`.

`output/playwright/jet-render-quality-2026-10-11/cost-r1/report.json` : `cf1319e7c6f8fe2bb01c3de07e31fb02aa33b34e56ed14601a036630245d8250`.

`output/playwright/jet-render-quality-2026-10-11/cost-r1/review.json` : `91c3c329ed2b1d78e87206115b2277729e0d21210d18a769ad97a05e4bcc03ef`.

`output/playwright/jet-render-quality-2026-10-11/current-cost-r4/report.json` : `c3a90ef1501ff952dfd58b86bb8eec3af395f6dd24d1a256b016ff198e4f634e`.

`output/playwright/jet-render-quality-2026-10-11/current-cost-r4/review.json` : `233d815cafc292e8c4916ed4d3ce53001f102a3502264ae5194cd26da31de86f`.

`artifacts/jet-render-quality-2026-10-11/native-r6/report.json` : `35690eccda3b085dbf3bb932844bb1753624075fba605b84191bc678f2d24448`.

`artifacts/jet-render-quality-2026-10-11/native-r6/review.json` : `07b5a13565d84db2fe6643ad4dc6d00c251bd226f852c980da75ed8156db08a1`.

`artifacts/jet-render-quality-2026-10-11/native-full-r4/report.json` : `baf0562b00d7929851b301e714de494c93c944a0dae3d5791f2df3500926bc0d`.


## Archive qualifiée

`artifacts/jet-render-quality-2026-10-11/source-qualified-r1` :
357 fichiers runtime, 379 fichiers archivés avec protocoles/reçus courants,
empreinte runtime exacte **6d4b**, job `tmp_de7f765d`, exit 0.
Index SHA-256 `4c0c16c69ae31d4e597bd0feb8d6250a2d8e18e91289a86fa40b480a9f8f68e6`.
Ce n’est pas un paquet autonome. Les originaux PNG restent aux chemins des
rapports ; les protocoles historiques `held-protocol-r1` et `native-protocol-r5`
restent distincts. La copie documentaire archivée précède l’ajout de ce pointeur.

## Suivi R0b

La [matrice native du 11 octobre](./BASELINE_ROADMAP_2026_10_11.md) passe
depuis sur le défaut 64a3/6d4b : 80 fenêtres, 97 JSON relus. L’option manuelle
n’y est pas activée ; sa qualification reste celle décrite ici. R2, les autres
profils/options et Windows restent ouverts.
