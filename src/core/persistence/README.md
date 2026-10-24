# Persistance Flame Core — C6

API publique : `index.ts`. Les paramètres décrivent des effets **visuels**.
Ces helpers n'importent pas la façade, ne créent aucun renderer/device et
n'installent ni timer, ni écouteur, ni sauvegarde dans la boucle de frame.

## Document v1 et admission

Le document contient exactement `version: 1`, `preset`, `combustion`, `flow`,
`render`, `camera: { position, target, fov }` et `tier`. Les trois groupes sont
des surcharges partielles de la recette, `{}` conservant celle-ci. Aucun champ
de simulation, outil transitoire ou asset n'est exporté.

`createSceneDocument(preset = 'bois', tier = 'M')` crée le document initial.
`validateSceneDocument(unknown)` valide et copie le document ;
`parseSceneDocument(json)` le lit et `serializeSceneDocument(unknown)` le valide
puis le sérialise dans un ordre stable. Toute erreur de schéma lève un
`SceneDocumentError` en français, avec le chemin du champ. Les versions futures,
champs inconnus, nombres non finis et valeurs hors bornes sont refusés.

Les bornes complètes sont exportées par `SCENE_PARAMETER_LIMITS`. Les entiers
de rendu sont stricts ; les divisions et portes de l'effet ont un seuil non
nul. La caméra accepte un FOV de 10 à 100°, des coordonnées de ±1 000 unités
et une distance cible de 0,01 à 50 hauteurs de recette. JSON limité à 16 384
caractères. Ce document n'est pas un bundle legacy `.flame-scene`.

**Ordre d'intégration :** lire/valider le lien, sinon l'autosave, sinon créer le
document par défaut ; traiter les erreurs ; ensuite seulement appeler
`FlameCore.create({ canvas, preset: document.preset, tier: document.tier })`.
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

## Client Effect du studio

`scenePersistence` (`client.ts`, réexporté par `index.ts`) expose `validate`,
`save`, `load`, `clear`, `readShared`, `share` et `prepare`. Le studio prépare
le backend après sa disponibilité ; l’admission initiale et les écritures
restent synchrones avec le chemin compatible tant qu’Effect est absent.
Le chargement ne mémorise aucune scène et ne rejoue aucune écriture.

Le backend `sceneEffects.ts` est importé à la demande. Il utilise le même
validateur v1 et un service de stockage injecté, avec erreurs typées.
`share()` démarre la copie avant son premier await, observe immédiatement
les rejets, et conserve le lien sélectionnable en cas de refus. Un
`AbortSignal` peut interrompre l’observation, sans annuler une copie native
déjà envoyée. Aucun effet n’est exécuté dans la boucle de rendu.
Voir le [journal persistance](../../../docs/EFFECT_PERSISTENCE_2026_10_24.md)
pour les contrats, le chemin compatible et les essais réellement exécutés.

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

Depuis le 23/10, ce helper charge son scope Effect à la demande et accepte
`signal?: AbortSignal`. L’annulation attend un rendu asynchrone en cours,
puis ignore tout callback d’encodage tardif. Le studio vérifie également
que la scène est encore courante avant de télécharger le PNG. Voir le
[journal photo/campagnes](../../../docs/EFFECT_CAPTURE_CAMPAIGNS_2026_10_23.md).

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
