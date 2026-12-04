# Persistance Flame Core — C6

API publique : `index.ts`. Les paramètres décrivent des effets **visuels**.
Ces helpers n'importent pas la façade, ne créent aucun renderer/device et
n'installent ni timer, ni écouteur, ni sauvegarde dans la boucle de frame.

## Document v2 et admission

Le document contient `version: 2`, `preset`, `combustion`, `flow`,
`render`, `camera: { position, target, fov }` et `tier`. Le champ facultatif `domainScale` multiplie les trois dimensions physiques de la recette. Les valeurs acceptées sont 1, 1.15, 1.3, 1.5 et 2. Le format canonique omet la valeur 1, également utilisée pour les anciennes scènes. Le triplet facultatif `domainSteps` applique de −0,5 à 2 blocs de 16 cellules par quarts de bloc en largeur, hauteur et profondeur. Le format canonique omet le triplet nul. Les trois groupes sont
des surcharges partielles de la recette, `{}` conservant celle-ci. Aucun champ
de simulation, outil transitoire ou asset n'est exporté.

Exception (C75, C76) : les clés de rendu `fireGlow`, `fireGlowRadius`, `edgeFade`,
`edgeFadeCells` et `sharpen` (`SCENE_RENDER_NEUTRAL`) sont toujours explicites
dans un document validé. Absentes d'un document lu, elles prennent leur valeur
neutre (gains à 0, largeurs par défaut du moteur), jamais celle de la recette :
une scène enregistrée avant ces réglages garde son image.

`createSceneDocument(preset = 'bois', tier = 'M')` crée le document initial ;
il porte les valeurs de la recette pour ces cinq clés, si bien qu'une scène
nouvelle enregistrée se relit à l'identique.
`validateSceneDocument(unknown)` valide et copie le document ;
`parseSceneDocument(json)` le lit et `serializeSceneDocument(unknown)` le valide
puis le sérialise dans un ordre stable. Toute erreur de schéma lève un
`SceneDocumentError` en français, avec le chemin du champ. Les versions futures,
champs inconnus, nombres non finis et valeurs hors bornes sont refusés.

Les bornes complètes sont exportées par `SCENE_PARAMETER_LIMITS`. Les entiers
de rendu sont stricts ; les divisions et portes de l'effet ont un seuil non
nul. La caméra accepte un FOV de 10 à 100°, des coordonnées de ±1 000 unités
et une distance cible de 0,01 à 50 hauteurs de recette. JSON limité à 16 384
unités UTF-16. Les lecteurs refusent les clés dupliquées à toute profondeur.

### Positions de recette

- `emitters` associe jusqu’à 8 identifiants de brosse de la recette à des
  positions monde XYZ en mètres. Chaque position fixe l’origine `a` de la
  brosse.
- `obstacles` associe jusqu’à 64 identifiants à des positions monde XYZ en
  mètres. `solide-N` identifie le solide de recette et son maillage associé.
  `N` est son numéro dans le catalogue de référence à partir de zéro. Garder
  cette correspondance lors de l’évolution du catalogue. La position fixe
  l’ancre `a` du solide. `decor-piece` (Bois) et `decor-bougie` (Bougie)
  fixent la position du groupe racine du décor assemblé.

Les ancres respectent les bornes inclusives de la grille du document,
avec `x ∈ [−largeur/2, largeur/2]`, `y ∈ [0, hauteur]` et
`z ∈ [−profondeur/2, profondeur/2]`. La grille tient compte du tier, de
`domainScale` et de `domainSteps`. Le déplacement conserve les dimensions
et l’orientation de la forme d’origine. Le domaine délimite le masque.

À la lecture, v1 produit un document v2 avec ses paramètres et les poses
de recette. En v2, les maps absentes ou vides ont ce même effet. Les deux
lecteurs omettent les maps vides et les écrivains émettent la version 2.

**Ordre d'intégration**. Valider le lien ou l’autosave, résoudre les poses
et préparer les masques déplacés, puis créer le moteur.
Conserver le document logique côté UI et ses surcharges explicites, plutôt que
les valeurs de rendu temporairement abaissées par le gouverneur de qualité.
Un document corrompu n'est jamais transmis à un constructeur GPU.

## Autosave et partage

- `saveAutosave(document, storage?)` valide avant `setItem`.
- `loadAutosave(storage?)` renvoie un document validé ou `null` si absent.
- `clearAutosave(storage?)` supprime uniquement `flame-core:scene:v1`.

Résultat : `{ ok: true, value }` ou `{ ok: false, message }`. L'accès au getter
`localStorage`, les quotas et chaque opération sont protégés par `try/catch`.
Une entrée corrompue reste conservée jusqu'à suppression explicite. Appeler la
sauvegarde sur modification du document logique, jamais sur `onMetrics`.

`createShareUrl(document, baseUrl?)` renvoie une URL absolue, avec le document
JSON UTF-8 encodé en base64url dans `#flame-core-v1=…`. Le chemin et la query
existante sont conservés ; aucune donnée du document n'est ajoutée à la query.
`readSceneFromUrl(url?)` valide le fragment ; un hash absent renvoie `null`, un
hash inconnu/corrompu provoque une erreur FR. Le lien prévaut sur l'autosave.
Les variantes bas niveau sont `encodeSceneHash` et `decodeSceneHash`.
Les helpers ne naviguent pas et ne modifient pas `history` ou `location`.
L'encodage n'est ni un chiffrement ni une signature d'intégrité.

## Photo ponctuelle

```ts
const blob = await captureStill({ canvas, renderFrame }, { type: 'image/png' });
```

Appeler depuis une action utilisateur, après préchauffage. `renderFrame` doit
produire une frame composée complète avec le renderer existant ; il peut
renvoyer une promesse. Puis `canvas.toBlob` est appelé immédiatement, dans la
même pile pour un rendu synchrone. PNG par défaut, JPEG/WebP et qualité [0, 1]
optionnels. Le helper renvoie le `Blob`, sans télécharger ni lire les volumes.
Le navigateur peut revenir au PNG si un format demandé n'est pas pris en charge.

Le branchement dans le shell et le rendu ponctuel de la façade ne font pas
partie des fichiers C6. La façade courante n'expose pas de méthode publique
pour rendre la composition à la demande. Ne pas contourner ses membres privés,
ni créer un second renderer pour la photo. De même, `render.lightSteps` est
structurel dans le renderer courant : son application à une scène restaurée
devra être branchée à la construction, pas seulement via `setRenderParams`.

Tests : `node --disable-warning=ExperimentalWarning --experimental-strip-types scripts/test-core-persistence.mjs`.
Ils couvrent le schéma, les corruptions, le transport, les refus de stockage
et l'ordre rendu/encodage avec doublures. Ils ne certifient pas les pixels GPU.

Contrôle navigateur local du 17/10/2026 (Chromium, Portly 5206) : autosave et
lien relus, PNG 2D 64×32 décodé avec pixel attendu ; PNG du banc actif Bois/S
décodé en 1200×1193 (876 056 octets), après un seul `onMetrics` ponctuel
demandé par clic, désabonné immédiatement. Aucun accès privé à la façade.
Ce contrôle couvre l'encodage natif en animation ; photo en pause, raccordement
au shell et restauration de `lightSteps` restent à qualifier lors de la fusion.

## Planche d'images (C79)

```ts
const { blob, plan } = await captureSheet(core, { count: 16, seconds: 2, loop: true, signal, onProgress });
```

`captureSheet` demande des images à l'horloge d'export de la façade
(`exportFrames`, absente du moteur wasm : message clair), les assemble et rend
un PNG RGBA 8 bits en alpha droit, sRGB. `flipbook.ts` est pur et testé sur CPU :
grille, nombre de pas, fondu de boucle en HDR linéaire prémultiplié,
transformation de sortie (ACES puis sRGB) appliquée une fois, alpha visuel
`max(couverture de suie, lumière affichée)`. `png.ts` encode sans passer par un
canevas 2D, qui perdrait la teinte des halos faibles en prémultipliant sur 8 bits.
La simulation visible a avancé de `plan.advancedSeconds` à la fin (`onSteps`
donne les pas réellement exécutés, aussi en cas d'annulation). `sheetFraming.ts`
(pur) calcule le cadrage « Feu entier » : boîte de simulation entière dans la
case, direction de vue gardée.
Définitions, limites et preuves : [journal C79](../../../docs/refonte/journal/C79.md).

Tests : `node --disable-warning=ExperimentalWarning --experimental-strip-types scripts/test-core-flipbook.mjs`.

Le champ v1 facultatif `gust` contient la fréquence (1 à 120 rafales par minute simulée) et le vecteur d’accélération supplémentaire au pic (norme maximale 50 m/s²). Une scène sans ce champ conserve son vent continu.

Les options de rafale `spread` (demi-angle du cône en degrés, 0 à 180) et `variation` (réduction maximale du pic en pourcentage, 0 à 100) valent zéro par défaut et sont alors omises.

Les champs facultatifs de rafale `durationVariation` et `gapVariation` règlent les écarts de durée du souffle et de l’accalmie (0 à 90 %). Les valeurs nulles sont omises.

Les champs facultatifs `toolRadii`, `paddleSettings`, `carriedPilot` et `shortcutsEnabled` décrivent les réglages des outils. Les rayons neutres (1), la veilleuse allumée et les raccourcis activés sont omis. La cible de palette est en mètres et son angle en radians.

Le champ facultatif `selectedTool` inclut les outils, la palette et les sorts selon la recette. `paddleEquipped` indique une palette associée à l’arrosoir ou au souffle.
