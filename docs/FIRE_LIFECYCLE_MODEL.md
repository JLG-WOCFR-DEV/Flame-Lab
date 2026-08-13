# Modèle d’état feu, émission et extinction

## 1. Pourquoi séparer les états

L’exemple volumétrique permet d’arrêter l’injection de température et de laisser la fumée se dissiper. Ce comportement ne suffit pas à dire qu’un matériau a été physiquement éteint. L’UI et le code doivent distinguer commande d’émetteur, combustion gazeuse et état du solide.

## 2. Trois machines d’état

### Émetteur VFX

```text
disabled
→ emitting
→ emissionStopped
→ emitting
```

Cet état contrôle les nouvelles quantités injectées. Il ne contient pas de fuel ou d’énergie physique.

### Gaz réactif futur

```text
unignited
→ igniting
→ burning
→ starved      (fuel ou O₂ insuffisant)
→ cooling
→ extinguished
→ reigniting   (si conditions réunies)
```

### Solide combustible futur

```text
cold
→ heating
→ pyrolyzing
→ charring
→ smoldering
→ depleted
ou
→ cooled/extinguished
```

## 3. État produit proposé

```ts
interface FireLifecycleState {
  emitter: "disabled" | "emitting" | "emissionStopped";
  gas: "notModeled" | "unignited" | "igniting" | "burning" | "starved" | "cooling" | "extinguished";
  solid: "notModeled" | "cold" | "heating" | "pyrolyzing" | "charring" | "smoldering" | "depleted" | "cooled";
  cause?: "manualStop" | "fuelDepleted" | "oxygenStarved" | "waterCooling" | "inerting" | "domainReset";
}
```

Tant que la physique causale n’existe pas :

```text
gas = notModeled
solid = notModeled
```

## 4. Libellés UI

### Autorisés en A1

- Démarrer l’émission
- Arrêter l’émission
- Fumée résiduelle
- Réinitialiser le volume

### Interdits en A1

- Éteindre le feu
- Extinction par manque d’oxygène
- Refroidissement par eau
- Combustible consommé

Ces libellés deviennent disponibles uniquement quand le mécanisme existe et est observable.

## 5. Événements timeline

```ts
interface FireTimelineEvent {
  id: string;
  at: number;
  type:
    | "emitter.start"
    | "emitter.stop"
    | "solid.ignite"
    | "solid.pyrolysis.start"
    | "gas.starved"
    | "water.spray.start"
    | "fire.extinguished";
  targetId?: string;
  parameters?: Record<string, number | string | boolean>;
}
```

Ne pas émettre `fire.extinguished` à partir de `emitter.stop`.

## 6. Critères de véritable extinction

Au moins un mécanisme causal, des variables d’état et une condition stable :

- fuel de surface/gaz sous seuil ;
- O₂ sous seuil et pas de réallumage ;
- température/enthalpie sous ignition après refroidissement ;
- pyrolyse arrêtée ;
- chaleur libérée proche de zéro ;
- état persistant pendant une fenêtre définie.

Le seuil exact appartient au modèle et aux cas de validation, pas à un simple timer visuel.
