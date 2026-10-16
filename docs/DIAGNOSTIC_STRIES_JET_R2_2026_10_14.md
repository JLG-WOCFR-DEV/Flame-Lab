# Champs et contributions des stries du jet — diagnostic R2

14 octobre 2026, Europe/Paris. Jet MC Safe à 3 s, vie neutre et optique active, champs/caméra figés. Le diagnostic reçoit trois volumes décodés, des coupes du véritable sampler et des vues séparant les contributions. **La présence du film de combustible est exclue dans cette fixture ; les stries restent dans l’émission gazeuse seule.** Le déplacement de rendu par la vitesse est la prochaine hypothèse à borner. Ce diagnostic ne prouve pas encore la cause complète et ne fournit pas un correctif approuvé. Runtime ace9/6334 et défaut conservés.

## Boucle de diagnostic et hypothèses

Commande reproductible : `node scripts/diagnose-jet-stripes.mjs artifacts/adaptive-ray-refinement-2026-10-14/pilot-r1/reference128-0.png`. Sortie 1 attendue : `red-local-striation-proxy`, 3,3334 codes contre une borne de 2. Le cas est réduit à un état figé, une caméra et une région dans le corps du jet, sans mouvement ou UI intervenant dans la mesure.

La région x=[300,560), y=[460,530) utilise les codes RGB pondérés 0,2126/0,7152/0,0722. Chaque colonne retire une moyenne verticale de neuf pixels, puis les amplitudes absolues sont moyennées. L’agrégation préalable des colonnes annulait les phases et ne détectait pas le symptôme ; elle a été écartée. Le proxy courant peut aussi signaler du grain ou du détail fin. **Un passage sous la borne n’approuve ni la silhouette, ni le mouvement, ni un correctif.** Les captures et planches restent relues visuellement.

Hypothèses avant les probes : structures déjà présentes dans les champs ; déformation par leur échantillonnage ; amplification par l’émission ou le scattering. Augmenter le budget réduit le signal, mais le garde rouge : 7,8681 à 40, 5,4656 à 80 et 3,3334 à 128, sur la référence reçue du pilote précédent.

## Reçus et relecture indépendante

Chrome/Apple Metal, grille 64 × 64 × 128 ; viewport 1 280 × 900, DPR 1 ; scène 879 × 779, volume 369 × 327. MacCormack, vie de 1 s à sorties neutres, optique 0,9/4 linéaire, cache classique off. Aucun opérateur de simulation changé.

Lot courant `pilot-r3` :

- `dyeA`, `flameA`, `velocityA` décodés en **4 718 592 valeurs Float32**, soit 18 874 368 octets avant gzip ; SHA-256 des valeurs reçues, volumes entiers relus et finis. Ce ne sont pas les bits natifs RGBA16F conservés.
- **Trois coupes/12 288 positions**, sept vec4 par position et deux réceptions exactes par coupe. Coordonnées, dye brut, milieu réellement échantillonné, optique, émission totale, film et gaz sont lus depuis un storage buffer GPU explicitement déclenché.
- **32 PNG/16 A/A**, deux retours et deux références antérieures exacts, sept paires de hashes canoniques de champs ; horloge et caméra préservées.
- Trois passes et trois attributs GPU temporaires explicitement détruits ; queries drainées avant destruction du device partagé.

Le lecteur CPU vérifie chaque payload gzip, taille, checksum et valeur finie. Les centres de voxel du dye correspondent exactement aux valeurs décodées : écart maximal **0**. La réponse optique `clamp(5 × vie) × opacité` reste dans 10⁻⁵ : écart maximal **7,45058 × 10⁻⁸**. La décomposition de l’émission pleine en gaz + film passe sa borne relative fixe ; elle ne signifie pas que les images compositées et tonemappées sont additives.

## Plans actifs et vues neutres

Le premier lot reçu `pilot-r2` utilisait z=25/63/101 et des gains neutres arbitraires. Il passait les contrôles de réception, mais ses vues étaient trop sombres et ses coupes rataient une grande partie de la flamme active. Il reste conservé dans cette portée, sans conclusion causale.

Le lot courant choisit le maximum de la somme positive de vie par plan, z=78, puis z=76/78/80. Le CPU recalcule ce choix depuis le volume reçu. La somme de luminance linéaire de l’émission gazeuse sur ces trois coupes sert à apparier les vues neutres : gain vie **13,5987073**, gain densité **46,3265253**. L’égalité est contrôlée sur les sources des coupes ; **la luminance à l’écran n’est pas appariée** et les distributions spatiales diffèrent.

![Coupes GPU et champs décodés](../artifacts/jet-stripe-diagnostic-2026-10-14/pilot-r3/field-slices.png)

Les échelles des densités brutes/rendues et des températures brutes/rendues sont communes. Autres colonnes : échelle propre annoncée ; couleur racine carrée normalisée, y monde vers le haut, interpolation visuelle nearest. Les coupes montrent un milieu de rendu plus morcelé que les champs bruts autour de la flamme active. **2 973 positions** changent de température de plus de 10⁻⁵, delta maximal **10,34375 unités du modèle**. Les différences incluent les règles du sampler ; elles ne sont pas attribuées entièrement à un opérateur physique ou à une erreur d’interpolation.

## Contributions et verdict

Film obtenu en appelant la loi d’émission originale avec extinction optique nulle ; gaz = émission pleine − film. Aucun duplicata de la palette ou des seuils d’émission. Les vues isolées conservent le même milieu et la même transmittance. Les vues vie/densité sont des visualisations, pas des presets.

![Contributions à 128 pas](../artifacts/jet-stripe-diagnostic-2026-10-14/pilot-r3/contributions-128.png)

Dans tout le volume décodé, fuel min/max/moyenne = **0/0/0**. Sur les coupes, film actif = 0 ; émission seule et gaz seul ont des pixels exactement identiques aux deux budgets. Retirer le scattering conserve le signal rouge et les stries visibles. Cela exclut ces deux contributions comme nécessaires au symptôme dans cette fixture.

| Vue | Proxy 40, codes | Proxy 128, codes |
| --- | ---: | ---: |
| Original | 7,8681 | 3,3334 |
| Gaz seul | 7,8560 | 3,3313 |
| Scattering seul | 0,6372 | 0,2035 |
| Vie neutre appariée sur les coupes | 0,3632 | 0,1582 |
| Densité neutre appariée sur les coupes | 3,8043 | 1,4577 |

La vue vie devient une forme lisse et grise ; la densité montre davantage le panache. Ces images expliquent des contributions et ne remplacent pas le feu attendu. Le changement de réponse lumineuse, les sommes de sources appariées seulement sur trois plans et la transmittance empêchent de conclure que la palette est seule responsable. **Look non approuvé, cause complète ouverte.**

## Erreur QA reproduite et exécutions

Le lot `pilot-r1` est refusé : quatre erreurs TSL `volumeRenderOps.ts:304`, argument perdu dans les wrappers gaz/film. Sources et rapport refusés conservés. Un premier bootstrap minimal a échoué sur un import bare hors Vite ; ce refus ne reproduisait pas le bug TSL et reste distinct. La fixture servie par Vite reproduit ensuite la même erreur en une frame : `tmp_822799f9` sortie 1 attendue. Le passage explicite de `positionRay`, `volumeSample` et `flameOpticalSample` passe dans le même matériau réel : `tmp_3a7d2e60` sortie 0. Seul le wrapper QA change.

Prévalidation `tmp_49d9456f` sortie 0. Signal rouge `tmp_0f0ff7ef` sortie 1 attendue. Collecte corrigée R2 `tmp_2b2f215c`, lecteur R2 `tmp_1982a8f0`, figures R2 `tmp_8fe2fc59`, collecte active R3 `tmp_2f00ef0d`, lecteur R3 `tmp_d49387ba`, figures R3 `tmp_ebe19ff4` : sorties 0. Validation finale et archive consignées dans les opérations. Les scripts de repro restent dans des emplacements de diagnostic nommés, hors runtime.

[Rapport courant](../artifacts/jet-stripe-diagnostic-2026-10-14/pilot-r3/report.json), [relecture](../artifacts/jet-stripe-diagnostic-2026-10-14/pilot-r3/review.json), [signal initial](../artifacts/jet-stripe-diagnostic-2026-10-14/operations/initial-stripe-signal.json), [protocole refusé](../artifacts/jet-stripe-diagnostic-2026-10-14/operations/failed-protocol-r1/index.json).

## Suite

Prochaine intention R2 : limiter le déplacement de rendu par la vitesse à une distance bornée en cellules, en conservant direction, champs et optique ; comparer original, limite et bypass sur la même fixture. Vérifier d’abord positions/températures et bandes, puis langues fines, mouvement et coût avant toute intégration. Aucun coût de cette expérience n’est mesuré ici. Torche, Équilibré, six secondes, UI native, exports/SDK, physique et Windows/NVIDIA restent ouverts. R0–R7 et la gate Windows ne sont pas clôturés.
