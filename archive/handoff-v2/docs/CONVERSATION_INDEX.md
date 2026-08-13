# Index de la conversation et des artefacts

Ce fichier permet à un agent de retrouver l’origine d’une décision sans dépendre d’un historique de chat externe.

| Étape | Question/décision | Artefact principal |
|---|---|---|
| 1 | Plan SOTA pour simulateur de flamme 2D | `HANDOFF_COPILOT.md` §2, `docs/ROADMAP_REVISED.md` Track B |
| 2 | Faisabilité React + WebGPU + Three.js + Slang | `docs/ARCHITECTURE.md`, `docs/DECISION_LOG.md` ADR-001 à ADR-005 |
| 3 | Revue du texte Grok | `references/grok-review.txt`, `HANDOFF_COPILOT.md` §2 |
| 4 | Spike zéro-copie | `archive/v0.1-interop-spike.zip` |
| 5 | MVP fluide | `archive/v0.2-fluid-mvp.zip` |
| 6 | MAC/BFECC/multigrille/SDF/CFL | code courant, `archive/v0.3-original.zip`, `docs/NUMERICS.md` |
| 7 | Captures théière feu/fumée | `references/screenshots/` |
| 8 | Identification de l’exemple Three.js volumétrique | `docs/THREE_VOLUME_FIRE_EXTRACTION_MAP.md` |
| 9 | Réutilisation open source | `docs/OPEN_SOURCE_AUDIT.md`, `docs/OPEN_SOURCE_ADOPTION_MATRIX.md` |
| 10 | Roadmap multi-backend | `docs/EXECUTIVE_DECISIONS.md`, `docs/PR_SEQUENCE.md` |
| 11 | Handoff Copilot | `START_HERE.md`, `COPILOT_BOOTSTRAP_PROMPT.md`, `.github/copilot-instructions.md` |
| 12 | Durcissement du handoff | `docs/CI_POLICY.md`, `docs/TEST_MATRIX.md`, `docs/RISK_REGISTER.md` |

## Sources intégrées

### Texte fourni par l’utilisateur

`references/grok-review.txt` contient le texte transmis. Il sert de contexte et conserve ses formulations. Les corrections et décisions locales sont explicitement séparées dans le handoff.

### Captures

```text
references/screenshots/teapot-fire-01.png
references/screenshots/teapot-fire-02.png
references/screenshots/teapot-smoke-extinguished.png
```

Elles constituent une référence d’intention visuelle, pas une preuve des équations ou du code utilisé.

### Upstream Three.js

```text
references/upstream/threejs-r185/source.lock.json
```

Le lock contient tag, commit et Git blob SHA de l’exemple et de la licence. Le code upstream n’est pas considéré intégré tant que le fetch et les notices n’ont pas été validés dans une PR dédiée.

## Archives

- v0.1 : contrat d’interopération ;
- v0.2 : premier solveur fluide ;
- v0.3 : état avant handoff ;
- racine du dépôt : copie de travail enrichie, destinée à devenir le nouveau dépôt.
