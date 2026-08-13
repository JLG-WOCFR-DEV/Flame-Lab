# Contribuer à Flame Lab

## Prérequis

Lire `START_HERE.md`, `project-status.json`, `.github/copilot-instructions.md` et `docs/ROADMAP_ACTIVE.md`.

## Installation

```bash
npm install
npm run validate:project
npm run typecheck
npm run build
```

Après création d’un lockfile revu, préférer `npm ci` en CI et pour les reproductions.

## Règles de changement

- une intention principale ;
- ne pas mélanger UI, équations, architecture, licence et montée de version ;
- rollback explicite pour une modification GPU ;
- tests exécutés et non exécutés listés séparément ;
- performance contextualisée ;
- capture et paramètres pour un changement visuel ;
- provenance pour tout code tiers ;
- conservation des deux backends sauf décision documentée.

## Shaders Planar2D

```bash
SLANGC=/path/to/slangc npm run shader:build
npm run shader:check
npm run bindings:check
git diff -- src/shaders/generated
```

Toute modification de binding synchronise Slang, WGSL, TypeScript, contrôles et documentation.

## Volume3D

Le compute reste en TSL pendant le jalon alpha. Ne pas porter une seule passe isolée vers Slang sans protocole de parité. Le reset doit conserver le device et les allocations 3D.

## Definition of Done

Consulter `docs/TEST_MATRIX.md`, `docs/VALIDATION_AND_ACCEPTANCE.md` et `docs/VALIDATION_0_4_ALPHA.md`.
