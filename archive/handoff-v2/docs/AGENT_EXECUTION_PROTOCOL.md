# Protocole d’exécution pour Copilot/agents

## Lecture obligatoire

Avant toute modification :

1. `START_HERE.md`
2. `handoff.json`
3. `.github/copilot-instructions.md`
4. `docs/EXECUTIVE_DECISIONS.md`
5. `docs/IMPLEMENTATION_STATUS.md`
6. `docs/STATIC_CODE_AUDIT.md`
7. `docs/PR_SEQUENCE.md`
8. la spécification de la PR courante.

## Cycle d’une tâche

```text
Understand
→ Reproduce
→ Plan
→ Implement minimally
→ Validate
→ Compare against baseline
→ Document evidence
→ Update status/ADR
```

### Understand

- identifier backend, invariant et niveau de preuve ;
- vérifier que la tâche n’appartient pas à une PR ultérieure ;
- relever les fichiers normatifs concernés.

### Reproduce

- aucune correction sans reproduction ou raison statique démontrable ;
- consigner commandes, environnement et sortie ;
- ne pas masquer un échec par un fallback silencieux.

### Plan

Le plan doit préciser :

- fichiers modifiés ;
- invariants préservés ;
- risques ;
- tests ;
- rollback ;
- éléments explicitement exclus.

### Implement minimally

- pas de refactor opportuniste ;
- pas de mise à jour de dépendance hors portée ;
- pas de changement de rendu caché ;
- pas de nouveau readback par frame ;
- pas de second `GPUDevice` ;
- pas de destruction d’un device par un backend non propriétaire.

### Validate

Exécuter les checks applicables et joindre les résultats réels. Les formulations « devrait fonctionner » ne comptent pas comme preuve.

### Document

Mettre à jour :

- `docs/IMPLEMENTATION_STATUS.md` ;
- rapport de baseline/parité/performance ;
- ADR si décision structurante ;
- notices si code tiers ;
- manifeste ;
- task graph si dépendances changent.

## Stop conditions

L’agent s’arrête et demande une décision lorsqu’il rencontre :

- nécessité de changer le modèle physique dans une PR non physique ;
- conflit de licence ;
- besoin d’un nouveau package majeur ;
- impossibilité de conserver le device partagé ;
- différence visuelle non expliquée pendant une PR de parité ;
- absence de matériel/browser pour prouver le critère principal ;
- dépassement du budget de diff PR-000 ;
- décision Go/No-Go Slang 3D ambiguë.

## Format du rapport de fin

```text
Scope completed
Files changed
Commands executed
Evidence produced
Acceptance criteria: pass/fail/not-run
Known limitations
Rollback
Next allowed PR
```
