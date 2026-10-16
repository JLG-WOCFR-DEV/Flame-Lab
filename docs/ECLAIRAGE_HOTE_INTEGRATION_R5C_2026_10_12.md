# Lumière de l’hôte dans l’exemple Three.js — R5c

L’exemple montre maintenant la fumée froide avec une **clé SpotLight blanche**
à intensité artistique 320, portée 30, position (3,8,6), cible (0,3,0), sans
ombres. Elle remplace la clé directionnelle et reste propriété de l’hôte.
**20 couples source/profil**, champs figés à 3 s, et deux parcours compilés
Jet/Fumée Safe passent. L’application principale et son shader sont inchangés.

## Deux conditions de rendu

`FlameVolumetricLightingModel.direct` ignore une lumière analytique dont
`distance` est absent : une `DirectionalLight` ne diffuse pas dans ce volume.
Un spot sans routage reste également absent de la passe volumétrique, qui
utilise le layer 10. Le premier pilote conserve ces images sans contribution.

`renderEffect()` active donc le spot sur le layer 10 **pendant le rendu**, puis
restaure son masque dans un `finally`. Le masque revient à 1 entre les frames,
y compris en cas d’exception. Le contrat de chargement réservant le layer 10
reste inchangé : laisser une lumière de l’hôte sur ce layer bloquerait un
nouvel import. Aucun nouveau renderer/device, boucle, readback par frame,
source gazeuse ou ressource de simulation. Une cible de lumière non rendue
est ajoutée ; le spot est détruit avec l’hôte. Les réglages restent artistiques.

## Preuve à champs et temps fixés

La fixture reprend la page et le module réels de l’exemple. Elle importe les
20 paires natives reçues dans la [matrice R5](./EXPORTS_NATIFS_5_PROFILS_R5_2026_10_12.md),
arrête explicitement la boucle et avance 360 pas. Comparaisons : directionnel
sans/avec routage, spot 0/65/320 ; volume et décor seul, deux captures chacun.
Les masques des lumières reviennent à 1 après chaque capture.

**440 PNG décodés**, **200 A/A exactes** ; rendu réel et rollback identiques
au spot choisi. **60 paires de champs bruts exactes** : velocityA, dyeA et
flameA, niveau 0 uniquement, dimensions/padding/format validés ; valeurs finies,
velocity/dye non vacues, flamme bornée. Trois champs ne qualifient pas tous les
champs ou leurs mips. Le reader décompresse les données GPU reçues et relit
les pixels ; pas de simple confiance dans un verdict de navigateur.

Le contraste signé est mesuré en codes RGB après affichage : composite moins
son décor seul, sur le masque où le spot choisi produit une différence absolue
≥8 codes de luminance pondérée. Ce masque est une mesure d’image, pas de masse
ou de support physique. Aucun gain photométrique ou de puissance n’est déduit.

| Profil | Pixels du masque | Directionnel sans routage | Spot 320 routé | Écart |
| --- | --- | --- | --- | --- |
| low | 305995 | 28.89 | 45.26 | 16.37 |
| safe | 303992 | 28.93 | 45.22 | 16.29 |
| balanced | 304352 | 28.88 | 45.43 | 16.55 |
| reference | 304662 | 28.75 | 45.92 | 17.17 |
| high | 304411 | 28.71 | 46.01 | 17.29 |

[Lecture indépendante](../output/playwright/host-volume-light-2026-10-12/full-r2/review.json) : rapport
`a2cee1e5c0ad80c7af9392fd6f9c2de99bd497a3609a20a97805d6a149d149c6`, reader `a7609f041bcbaba20bc7652e1ca219391f2f6bde5575d47d3023fafbada53def`.
Les captures inspectées montrent un panache gris plus lisible ; diffusion et
détail restent limités. Ce n’est pas une qualification esthétique finale.

## Exemple réellement compilé

Sorties distinctes : `1c8759f643e87cd93e97d61e6ef326e8559448d0f3e9a9cf164610d2152b45ac` — **47 fichiers**. Deux paires
natives Safe chargées par le contrôle fichier : lecture >3 s, quatre exports
reçus, checksum, réimport à zéro, version incompatible préservant effet/caméra,
annulation pendant compute et retrait pendant fence passent. Hôte et
renderer/device partagés restent vivants. Huit captures, 1100/560 px,
fichier au clavier et absence de débordement horizontal vérifiés.

- [Jet compilé](../output/playwright/host-volume-light-2026-10-12/compiled-animated-jet-r4/review.json).
- [Fumée compilée](../output/playwright/host-volume-light-2026-10-12/compiled-blown-smoke-r4/review.json).
- [Exception du vrai renderEffect](../output/playwright/host-volume-light-2026-10-12/render-guard-r1/report.json) :
  erreur CPU injectée avant le GPU, masque 1 restauré, root/décor conservés,
  import natif suivant en pause à zéro PASS. Aucune erreur shader simulée.

## Échecs et portée

`full-r1` échoue sur la comparaison entre deux instances de spot : un seul
canal diffère d’un code sur 2 939 200 canaux, max 1, MAE 0,00000034.
Les A/A et champs sont exacts. La fixture utilise ensuite **le spot réel**
comme référence ; `full-r2` passe sans assouplir les comparaisons exactes.
Ce changement corrige le protocole, pas un shader ; l’échec et ses fichiers
restent conservés.

Le premier parcours compilé, servi par Python, échoue sur trois connexions
HTTP réinitialisées, avant effet publié. Le serveur est vivant, mais ces
trois requêtes de modules ne figurent pas dans son journal ; la cause précise
n’est pas démontrée. Une table Node immuable des 47 fichiers sert ensuite le
même build et les parcours inchangés passent. Une préparation sur le port
encore réservé est arrêtée ; le port 5207 est utilisé, puis le serveur fermé.
Aucun essai en échec n’est transformé en succès.

Warnings conservés dans tous les rapports. Les fixtures collectent les erreurs
GPU dès la création du device ; le collecteur du parcours compilé démarre après
bootstrap Torche et garde cette limite. Renderer/time/champs ne sont pas une
mesure de performance. VRAM exhaustive, physique, autres scènes, éclairage
expérimental R2d/cache et Windows restent ouverts.

## Identités et commandes

Runtime principal : `a188e48c703b41c66e74839be6a2e070e71c5b4211f67ae87fe039f2641381c4`,
357 fichiers ; build natif `db3b82f32f6de02cd888fb44c77cc564de61e5e5e3517c278446cc256daba4e6`,
sorties `398eac52089f5ce631972c4c0475192b23c048a584c64201f63d6c274f01126d` inchangées.
L’exemple et les outils QA sont hors de ce fingerprint runtime. Les preuves
natives précédentes restent attachées à ce build et à leur propre contexte.
Configuration 1, scène/autosave 8, bundle 2 et API 10 conservés.

Portly : `tmp_eb724c2f` validation avant ; `tmp_cf5a273d`/`tmp_b08a4e1f`
pilotes ; `tmp_2eaa4775` 20 cas/reader/compilation ; `tmp_962c2030` deux
consommateurs ; `tmp_04c876b3` exception/réimport, tous exit 0. Échecs :
`tmp_9a412d71`/`tmp_5281244d` comparaison, `tmp_0933ee4f` réseau, exit 1.
Les journaux sont dans `artifacts/host-volume-light-2026-10-12/operations/`.
Le serveur temporaire est arrêté. Le mandat R0–R7 reste actif, Windows normatif.

Validation après : `tmp_8d31e6a8`, exit 0 le 12 octobre à 01:05:17 UTC ;
`npm run validate:project` et `npm run build-provenance:check` PASS.

Archive relue : [evidence-qualified-r1](../artifacts/host-volume-light-2026-10-12/evidence-qualified-r1/archive-manifest.json),
1 240 fichiers hors index ; SHA-256 de l’index
`1b53e3f4aaec3c677ec389f9b4032fa14c24955e1daadb76ec01545580414c51`.
Portly `tmp_b113bc4b`, exit 0. Inclut les essais refusés, les sources des
outils, les paires natives et les 47 sorties compilées. Les 763 fichiers
de la référence runtime sont relus. Ce snapshot précède le présent pointeur
d’archive ; il ne constitue pas un paquet autonome.
