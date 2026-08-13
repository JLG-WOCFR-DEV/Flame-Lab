# Environnement de génération du handoff 0.3.3

Date : 2026-07-28

## Hôte

```text
Node.js        v22.16.0
npm            10.9.2
OS             Linux 6.12.13 x86_64 GNU/Linux
CPU            AMD EPYC 9V74 80-Core Processor
CPU exposés    5
RAM exposée    5.9 GiB
slangc         absent
package-lock   absent
node_modules   absent
WebGPU browser non disponible dans le conteneur
```

## Contrôles réellement exécutés

```text
PASS  node --check scripts/*.mjs
PASS  parsing de tous les JSON
PASS  parsing des workflows/issue forms YAML
PASS  npm run tasks:check
PASS  npm run memory:estimate
PASS  npm run validate:handoff
PASS  roundtrip ZIP : extraction + validate:handoff + integrity:check + memory:estimate
```

Le dernier `validate:handoff` a confirmé :

```text
20 artefacts WGSL structurellement contrôlés
20 contrats de bindings contrôlés
GPUDevice unique / MAC / BFECC / multigrille / CFL / SDF / zéro readback détectés
hiérarchies numériques et plan de 68 dispatches contrôlés
53 documents normatifs présents
16 tâches Copilot, graphe acyclique, PR-000 unique tâche ready
provenance Three.js représentée dans les notices
lock upstream valide, source upstream non fetchée
72 fichiers Markdown et 63 liens locaux contrôlés
```

## Tentative de lockfile

La commande suivante a été tentée :

```bash
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
```

Elle a dépassé le délai disponible sans produire de `package-lock.json` ni de `node_modules`. Cette étape reste donc **NOT RUN TO COMPLETION**, et non PASS/FAIL applicatif.

## Contrôles non exécutés

- `npm install` complet ;
- `npm ci` ;
- `npm run typecheck` avec les dépendances réelles ;
- build Vite ;
- compilation réelle Slang → WGSL ;
- exécution navigateur WebGPU ;
- benchmark CPU/GPU ;
- validation numérique ou scientifique ;
- fetch exact de la source Three.js dans le paquet.

## Interprétation

Les preuves du paquet sont structurelles et reproductibles sans dépendances. Elles n’établissent pas que l’application s’exécute. PR-000 reste obligatoire et `handoff.json.status` reste `pre-baseline`.
