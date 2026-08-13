# Spécification lifecycle GPU et perte de device

## Objectif

Garantir qu’un backend peut être initialisé, annulé, détruit, recréé et remplacé sans utiliser de ressource GPU après destruction ni laisser de ressource acquise tardivement sans propriétaire.

## Machine d’état

```text
idle
  → requesting-adapter
  → requesting-device
  → initializing-renderer
  → compiling-solver
  → ready
  → disposing
  → disposed

ready → lost → recovering → ready
ready → lost → failed
*     → failed
```

Toute transition doit être monotone pour une génération donnée.

## Génération de runtime

Chaque initialisation reçoit un `generationId` et un `AbortController`.

```ts
interface RuntimeGeneration {
  id: number;
  signal: AbortSignal;
  state: RuntimeState;
}
```

Après chaque `await`, le code vérifie que :

- le signal n’est pas aborté ;
- la génération est toujours active ;
- la ressource acquise est enregistrée dans un scope de destruction avant tout nouvel `await`.

## Resource scope

Le scope doit accepter des ressources acquises à n’importe quel moment, même après qu’une annulation ait commencé.

```ts
interface DisposableScope {
  add(dispose: () => void | Promise<void>): void;
  dispose(): Promise<void>;
  readonly disposed: boolean;
}
```

Si `add()` est appelé après `dispose()`, la fonction est exécutée immédiatement. Cette propriété corrige la course identifiée dans `AUD-001`.

## Ordre de destruction

Ordre cible pour le backend 2D :

1. arrêter la boucle d’animation ;
2. détacher observers/listeners ;
3. interdire toute nouvelle soumission ;
4. détacher la scène et les références de rendu ;
5. disposer `ExternalTexture`, material et geometry ;
6. disposer le solveur et ses textures/buffers ;
7. disposer le renderer ;
8. détruire le `GPUDevice` seulement si le runtime en est propriétaire ;
9. invalider la génération.

Pour le multi-backend, le `GpuRuntime` est propriétaire du device. Un backend ne détruit jamais un device partagé directement.

## Perte inattendue

Lors de `device.lost` avec raison autre que `destroyed` :

- arrêter immédiatement l’animation et les soumissions ;
- basculer l’UI en `recovering` ;
- conserver uniquement l’état CPU sérialisable : preset, paramètres, caméra, backend sélectionné ;
- détruire les wrappers et objets locaux sans attendre que les textures perdues soient réutilisables ;
- demander un nouvel adapter/device ;
- recréer renderer, pipelines, textures et backend ;
- réinitialiser la simulation ;
- afficher clairement que l’état volumétrique précédent a été perdu.

Maximum : une tentative automatique, puis action utilisateur explicite.

## Resize

Un resize de canvas ne doit pas reconstruire la grille de simulation. Un changement de résolution de simulation est une opération distincte : pause, allocation de nouvelles textures, initialisation, swap atomique, destruction des anciennes ressources.

## React Strict Mode

Le test minimal doit couvrir :

- mount → cleanup avant résolution de `requestDevice()` simulée ;
- cleanup pendant `renderer.init()` ;
- cleanup pendant compilation du solveur ;
- double mount/unmount ;
- erreur après acquisition du device ;
- erreur après acquisition du renderer ;
- reset pendant initialization ;
- switch backend pendant initialization.

## Critères d’acceptation

- aucune promesse tardive ne réactive un runtime annulé ;
- chaque ressource acquise possède immédiatement un propriétaire ;
- aucun `queue.submit()` après passage à `disposing` ;
- 50 montages/démontages sans croissance continue observée ;
- une perte de device simulée mène soit à `ready`, soit à `failed`, jamais à un état intermédiaire bloqué ;
- les logs contiennent génération, backend, étape et cause.
