# Affichage du laboratoire liquide 2D

## Notice

**Visuel** et **Diagnostic** lisent le même état GPU. Le choix d’affichage ne
réinitialise pas la scène et ne change ni chimie, ni pas de temps, ni commandes.
Diagnostic conserve les cellules et les couleurs de contrôle. Visuel lisse les
contours, applique une palette thermique artistique et un halo modéré.

Les couleurs sont non calibrées. Le bleu est un proxy de température, vapeur
de carburant et oxygène ; le voile clair est une représentation artistique de
vapeur refroidie. Le modèle ne simule ni suie ni condensation. Un gaz encore
chaud peut rester lumineux sans réaction active : seule la variation du bilan
`burnedFuel` sur un intervalle renseigne la combustion du modèle réduit.

[Fire-X](https://helgewrede.github.io/firex/) sert de référence qualitative.
Le lissage améliore la lecture du champ actuel ; il ne crée pas les langues de
feu ou les tourbillons absents du solveur. Aucune parité de rendu ou de physique
n’est revendiquée.

## Contrat technique

- Même `GPUDevice`, accès en lecture seule aux champs engagés du solveur.
- Reconstruction bilinéaire excluant les voisins solides ; énergie et capacité
  thermique interpolées avant conversion en température.
- Quatre passes : reconstruction HDR à deux sorties, flou horizontal, flou
  vertical, composite avec tone mapping. Aucun dispatch de simulation ajouté.
- Quatre textures `rgba16float`, dimensions quatre fois celles de la grille :
  1 572 864 octets en 64 × 48, 6 291 456 en 128 × 96, comptés dans le plafond
  mémoire. Allocation à l’initialisation, destruction explicite et sur échec.
- Aucun readback ni allocation de ressource GPU par frame. Aucun temps ou bruit
  indépendant de la simulation ne pilote le rendu.
- Le mode Diagnostic conserve le shader précédent et constitue le rollback
  d’affichage. Le choix est local à l’interface, sans évolution de scène sérialisée.

Les shaders sont une implémentation originale de fonctions d’affichage et d’un
flou gaussien séparable ; aucun code ou asset Fire-X n’est incorporé.

## Comparaison reproductible

Notice et protocole préparés par **Grok Expert**, puis revus par Codex le
26 septembre 2026. [Conversation de passation](https://grok.com/c/08020e91-7ecc-40fb-8751-696dd43026c1).

Utiliser la fixture `finite-fuel-5ml.json`, 64 × 48, le même cadrage 1440 × 900,
et les budgets explicites 240 / 360 / 360 / 720 / 0 sous-pas. Chaque légende
indique le mode, le checkpoint, `time` et `steps` issus du snapshot.

| Checkpoint | Observation visuelle à consigner |
| --- | --- |
| initial | Bac froid sans émission |
| heated | Silhouette, cœur/frange et halo dans les deux modes |
| igniter-off | Luminosité résiduelle et combustion mesurée distinguées |
| water-added / after-water | Voile visuel, baisse de luminosité, état du bac |
| water-free-control / after-water | État du témoin sans eau |
| pause-stable | Champs figés ; stabilité d’image à contrôler séparément |

`--compare-display` capture actuellement les deux modes au checkpoint **heated**
et exige mêmes champs, horloge et bilans. Les phases `igniter-off`, intervention
et `after-water` ont leurs captures Visuel ; `initial` et `pause-stable` n’ont
pas de PNG dans cette campagne. La série complète reste à réaliser.
Après l’eau, les durées simulées divergent : les budgets de sous-pas concordent,
mais ce n’est pas une comparaison à temps physique égal.

Séparer dans la revue : **observation à l’œil**, **preuve dans le rapport** et
**coût mesuré**. Le coût GPU propre au rendu et la cadence ne sont pas encore
mesurés. Les résultats réellement exécutés figurent dans
[la validation navigateur](./LIQUID_BROWSER_VALIDATION.md).

## Relais simple confié à Grok

1. Légendes des captures avec temps et sous-pas exacts.
2. Planche Visuel / Diagnostic au checkpoint chauffé.
3. Revue qualitative : silhouette, couleur, halo ; limites de la résolution.
4. Préparation de la série des autres checkpoints, sans image fictive.

Le navigateur Grok n’a pas accès au dépôt local : ses textes sont des
propositions à intégrer et ses scénarios ne constituent pas des exécutions GPU.
Les gates 128, réallumage, épuisement et Windows/3D restent des travaux distincts.

## Galerie intégrée le 27 septembre

Le générateur `scripts/liquids/create-liquid-visual-sheet.mjs` et le
[guide de capture](./LIQUID_VISUAL_CAPTURE_RUNBOOK.md), proposés par Grok puis
revus par Codex, sont intégrés au dépôt. Le générateur assemble les images
existantes, conserve leurs horloges et signale les vues manquantes. Il produit
une page hors ligne, adaptée aux écrans étroits et à l’impression.

[Ouvrir la planche des campagnes du 26 septembre](../artifacts/liquids/visual-2026-09-26/visual-sheet.html).
Les états et PNG restent ceux de ces campagnes ; la galerie ne lance aucun
calcul ni nouvelle validation GPU.

### Suite préparée le 27 septembre

Sol a ajouté le [manifeste de captures v1](./LIQUID_VISUAL_CAPTURE_MANIFEST.md).
La [planche avec associations explicites](../artifacts/liquids/capture-manifest-2026-09-27/visual-sheet.html)
réutilise dix PNG historiques ; aucune nouvelle capture GPU n'est produite.
La [grille qualitative](./LIQUID_VISUAL_REVIEW_GRID.md) adapte la proposition
générique de Grok.

L'[analyse Astra](./LIQUID_NEXT_VISUAL_STEP_2026_09_27.md) recommande une variante
optionnelle d'advection des vitesses, corrigée et bornée, pour comparer
l'amortissement des mouvements. Une variante optionnelle est désormais implémentée : voir le [contrat de transport](./LIQUID_VELOCITY_ADVECTION.md). Les contrôles bornés CPU/GPU, eau/témoin et les replays à temps cible sont exécutés ; voir les [résultats](../artifacts/liquids/advection-2026-09-27/RESULTATS.md).
La largeur sous-résolue de la source et la symétrie de l'allumeur restent des
limites distinctes ; aucune ressemblance supplémentaire à Fire-X n'est démontrée.
