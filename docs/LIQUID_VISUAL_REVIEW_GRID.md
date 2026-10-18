# Fiche de revue visuelle — feu et liquide 2D

Protocole générique proposé par Grok Expert, relu et adapté par Codex le
27 septembre 2026. [Conversation](https://grok.com/c/08020e91-7ecc-40fb-8751-696dd43026c1).
Aucune observation ci-dessous n’est un résultat prérempli.

## Trois scènes pédagogiques

| Scène | Observer | Donnée à consulter si disponible | Limite |
| --- | --- | --- | --- |
| Carburant dans le bac avant chauffe | Place du liquide, surface, état lumineux | Temps, pas, inventaire initial, température/énergie | Une image ne valide pas la masse ni la température |
| Après retrait de la source de chaleur | Silhouette, cœur/frange, évolution du halo | Variation du combustible consommé sur un intervalle, champs thermiques | La chaleur résiduelle peut rester lumineuse sans réaction |
| Ajout d’eau et témoin sans eau | Voile, atténuation, forme du panache au même cadrage | État initial apparié, dose admise, fenêtres de temps, taux mesurés | Un voile ne prouve ni condensation ni extinction ; mêmes pas ≠ mêmes durées |

## Grille qualitative

Noter une observation courte et séparer les hypothèses. Elles demandent un
examen des champs et du code avant toute conclusion.

| Critère | Question sur le rendu | Question sur la discrétisation | Question sur l’état simulé |
| --- | --- | --- | --- |
| Largeur du panache | Le halo modifie-t-il la largeur perçue ? | Combien de cellules couvrent la zone ? | Quelle est l’étendue réelle du gaz chaud ? |
| Silhouette | Le seuil de visibilité coupe-t-il une frange ? | Les frontières de cellules dominent-elles ? | Le champ présente-t-il les mêmes contours ? |
| Variation temporelle | Existe-t-il un effet animé indépendant ? | Les prises sont-elles assez rapprochées ? | Les champs évoluent-ils entre les instants ? |
| Cœur/frange | Palette et exposition masquent-elles un gradient ? | Ce gradient est-il résolu sur plusieurs cellules ? | Quel gradient thermique est enregistré ? |
| Halo | Est-il trop étendu ou lumineux ? | Quel est le pas des textures de rendu ? | Le halo ne mesure pas à lui seul un phénomène physique |
| Interaction avec le bac | L’image traverse-t-elle visuellement une paroi ? | Quelle est la géométrie discrète ? | Que disent les fractions et bilans près du solide ? |

## Libellés de galerie

- **Non capturé** : aucune image disponible pour cette vue.
- **Checkpoint absent** : l’état nommé ne figure pas dans le relevé.
- **Mode non renseigné** : le type d’affichage n’est pas documenté.
- **États non appariés** : l’identité des états avant comparaison n’est pas établie.
- **Coût GPU non mesuré** : aucune durée des passes d’affichage n’a été relevée.

## Fiche vierge

```text
Campagne / scène :
Checkpoint / instant simulé / nombre de sous-pas :
Mode d’affichage :
Image et rapport consultés :
Observation :
Hypothèse à examiner :
Donnée nécessaire pour la départager :
Conclusion limitée :
```

Cette fiche prépare une revue ; elle ne certifie ni physique, ni qualité visuelle,
ni performance. Tout désaccord entre image et bilan doit être documenté avant
de modifier le rendu ou le solveur.
