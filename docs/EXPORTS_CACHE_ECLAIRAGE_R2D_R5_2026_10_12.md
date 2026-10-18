# Exports du moteur avec cache lumineux actif

Lot R2d/R5 du 12 octobre 2026, runtime **db3b/a188 inchangé**.
Les sept recettes reçues de l’application native passent sur les cinq profils
avec le seul cache lumineux activé explicitement. Les exports du moteur
restaurent les champs, les buffers du cache, sa cadence et les images.
Le prototype reste **désactivé par défaut, coût NO-GO**.

## Couverture et résultats

Jet animé, Vortex, Impulsion, Fumée soufflée, Nappe, Bois et Pièce sont chargés
à partir des 35 paires JSON/bundle réellement reçues dans les campagnes
[Sources](./EXPORTS_NATIFS_5_PROFILS_R5_2026_10_12.md) et
[Scènes guidées](./EXPORTS_SCENES_GUIDEES_R5_2026_10_12.md).
Faible, Safe, Équilibré, Référence et Haute gardent leurs budgets de profil.
Flamme expérimentale, optique et fusion restent false ; le cache seul passe true.
Pièce utilise ses collisions statiques, pas une campagne de solide mobile.

Chaque cas avance 360 pas jusqu’à 3 s, puis produit une séquence de deux PNG
à 1 et 1,25 s. Les sept parcours vérifient succès, export concurrent refusé,
échec d’allocation injecté, préannulation, annulation pendant la simulation,
échec du second PNG et annulation après la restauration finale. Le propriétaire
de l’export concurrent termine bien son propre bake. Aucun téléchargement
partiel n’est émis par le cas d’annulation tardive.

La revue compare **4410 hashes** après restauration sur les
18 champs/buffers effectivement matérialisés par ces recettes : douze textures
et six buffers, dont les trois du cache. Le helper hash les mips disponibles.
La texture MacCormack non matérialisée n’est pas qualifiée par ce parcours.
Les buffers ancres, sommes et résultats sont conservés bruts et relus avant
bake puis après continuation : **210 fichiers**. Leurs
valeurs sont finies, les slots couvrent 32 768 échantillons ; la fumée froide
produit zéro RGB lumineux. Les hashes de restauration correspondent à ces
payloads ; les autres champs ont des hashes, avec pression/flamme scalaires
brutes également reçues. Aucun readback de volume ne survient dans le bake.
Les observations de campagne restent explicitement déclenchées.

**140 images** sont décodées : 70 stills avant/après, exacts en
pixels, et 70 frames dans 35 ZIP dont les CRC et métadonnées sont relus.
La continuation de douze pas après bake correspond au replay direct depuis
la même recette, champs et état CPU VFX compris. Les copies temporaires sont
libérées sans double destruction ; chaque moteur, cache et device est détruit.
Ces compteurs ne mesurent pas la VRAM du driver.

Les 35 configurations réexportées portent sceneLights=true, redémarrent en
pause à zéro et ne contiennent pas de champs GPU. Le lecteur décode les
bundles v2, compare sources/forces et vérifie nom et SHA de chaque fichier
modèle. Le booléen active le cache avec ses paramètres transitoires par défaut ;
il ne transporte pas sa mémoire lumineuse ni un checkpoint portable.
Dix mutations de métadonnées sont rejetées par les gardes du lecteur.

## Portée et décision

Chrome 154 visible, Apple Metal 3 non fallback, fixture de développement
1280 × 640, quatre fichiers de protocole explicitement fingerprintés et
357 sources runtime avant/après identiques. Ce fingerprint ne revendique
pas toute la fermeture transitive des imports de fixtures.
Le lot qualifie les blobs produits par le moteur. Le parcours de téléchargement
avec cache dans l’application native et le réimport GPU avec cache dans l’hôte
Three.js restent ouverts. Le build natif principal reste db3b/a188 ; ses
[80 fenêtres par défaut](./BASELINE_ROADMAP_2026_10_12.md) ont leur portée propre.

La séquence courte ne remplace pas les séquences longues déjà qualifiées avec
cache false. Elle ne certifie pas la matte des décors, le look final, la puissance
physique, le coût avec simulation ou Windows/NVIDIA. Le
[verdict de coût R2d](./COUT_JET_ANCRE_ECLAIRAGE_R2D_2026_10_12.md) reste NO-GO.
La capture Jet/Safe a été inspectée : grain et halo restent visibles ; aucune
amélioration esthétique n’est déduite de l’exactitude de restauration.
Prochaine intention de rendu : matte alpha fidèle et détail des flammes,
avec rollback puis nouvelle qualification du runtime si modifié.

## Preuves et essais conservés

- Campagne tmp_2eda1f36, exit 0, 03:53:46–04:05:41 UTC.
- Revue tmp_30e1533e, exit 0, terminée à 04:05:46 UTC.
- Rapport : output/playwright/cache-exports-2026-10-12/full-r1/report.json,
  SHA-256 2651584a6135ea2cd6bd992ce3e1e87d7f3e99b18df979ca93f2544ce77272de.
- Revue : output/playwright/cache-exports-2026-10-12/full-r1/review.json,
  SHA-256 ac43c1c5d8d98f1fdd65c43556a9ed47ddc0ec505ffe687b4fbf0948f71f8ed1.
- Lecteur exécuté : SHA-256 cb79efb4677c3c8bfcd3dee63f2d12d73aa9daa1d1ca6571fa1afe2033415b2a.

Pilotes Jet/Safe et Pièce/Safe PASS. Le premier lecteur échoue sur son attente
erronée de texture MacCormack ; sa source et son journal sont conservés.
Le lecteur corrigé relit les deux pilotes et la matrice, sans changement runtime.
validate:project préalable passe ; le complément de provenance échoue ensuite
sur un nom de script mal saisi (build:provenance:check). La commande correcte
build-provenance:check passe dans tmp_c8d8b176, exit 0. Aucune réussite de ce
premier job global exit 1 n’est revendiquée. Les validations finales et l’archive
sont consignées ci-dessous après réception.

Validation après modification : tmp_f5548eb7, validate:project et
build-provenance:check, exit 0, terminée à 04:10:12 UTC. Les 1 220
avertissements de la campagne sont conservés, sans segmentation par
activation ; aucune absence de nouveaux warnings du cache n’est certifiée.
Aucune erreur page/GPU n’est reçue.

Archive : artifacts/cache-exports-2026-10-12/evidence-qualified-r1,
621 fichiers hors index, toutes les copies relues et les 763 fichiers de
la référence source revérifiés. Index SHA-256 07776c9cbd3cd7e8a0b54262c47ea5599b95178267f27d02ec6098ee482e86b2,
job tmp_a5323239, exit 0. Les copies documentaires précèdent ce pointeur ;
l’archive référence les 357 sources runtime gelées et n’est pas un paquet autonome.
