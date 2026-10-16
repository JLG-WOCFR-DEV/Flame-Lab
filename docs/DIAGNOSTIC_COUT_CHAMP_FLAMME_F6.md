# Reprise F6 — diagnostic et réduction parallèle

Le mandat « continue » reprend la gate de coût refusée dans le
[rapport F2–F6](./EXECUTION_CHAMP_FLAMME_F2_F6_2026_10_05.md).
La réduction des bornes a été parallélisée et sa parité GPU est vérifiée.
**Le chemin complet reste plus lent que le dense : `activeBox=false` reste
le défaut, et F6b n’est pas ouvert.**

## Cause mesurée et changement

Le benchmark initial a reproduit le refus : 0,397 ms sous-boîte contre
0,202 ms dense, ratio 1,97. L’attribution séparée a mesuré 0,390 ms pour
les bornes seules, 0,070 ms pour l’advection sous-boîte seule et 0,145 ms
pour l’advection dense. L’encodage CPU était autour de 0,005 ms par soumission.
Le balayage GPU des bornes dominait ; les trois appels supplémentaires
n’étaient pas la cause principale dans cette fixture.

Une suppression des atomiques de padding nul, testée seule, n’a pas levé
le refus. La réduction parallèle par blocs 4³ a fait passer le coût isolé
des bornes à environ 0,148 ms ; son chemin complet restait à 0,278 ms contre
0,198 ms dense. Le kernel retenu utilise des blocs 8³ avec 64 invocations :
huit texels par invocation, puis six étapes de réduction en mémoire de groupe.
Sur 64×64×128, il utilise 1 024 groupes, contre 8 192 blocs dans la première
réduction. Les groupes partiels continuent à traverser toutes les barrières.

[volumeFlameDomainOps.ts](../src/volume/engine/volumeFlameDomainOps.ts)
conserve les mêmes trois dispatches, les buffers existants et le même contrat
de bornes : union densité/flamme, padding vers l’extérieur depuis la vitesse
globale projetée, croissance immédiate, contraction après hystérésis et
repli plein en cas de non-fini. Les atomiques de padding nul sont omises.
Les trois tableaux locaux de 64 `vec3` occupent 3 KiB de mémoire de groupe.
Ils ne sont pas des buffers GPU persistants supplémentaires.

L’advection reste dispatchée sur la grille entière. Ce lot réduit le coût
du calcul des bornes ; il ne constitue ni un dispatch indirect ni un solveur
par tuiles. Aucun changement de pression, de collision, de preset, de budget
de rendu ou de schéma de scène. Rollback : `activeBox=false`.

## Comparaison finale

Navigateur intégré local, WebGPU, grille 64×64×128. Neuf séries de 80
soumissions, ordre dense/boîte alterné, après préchauffage et avec fin de
queue explicite. Les pools de timestamps sont résolus entre les séries,
hors chronométrage, uniquement dans cette campagne déclenchée explicitement.

| Support | Dense | Bornes + sous-boîte | Ratio |
| --- | ---: | ---: | ---: |
| Localisé, immobile | 0,149 ms | 0,199 ms | 1,34× |
| Localisé, vitesse (3, 6, −2) | 0,143 ms | 0,196 ms | 1,38× |
| Plein | 0,147 ms | 0,274 ms | 1,86× |

Ce sont des médianes de temps écoulé incluant l’encodage CPU et la fin de
queue, pas une certification FPS. Les timestamps de l’attribution sont
quantifiés (pas observé 0,065536 ms) et portent sur la dernière soumission
du groupe : ils corroborent la localisation du coût mais ne donnent pas une
mesure précise des petites phases. Les mesures de variantes ne sont pas
une comparaison simultanée à fréquence GPU verrouillée.

**Décision : pas de promotion.** L’advection seule évite bien du travail
hors support, mais le suivi global annule ce gain, même après parallélisation.
Avant toute nouvelle architecture F6b, il faut démontrer qu’un suivi des
champs déjà présents peut amortir ce coût, avec des règles de couverture
explicites. Ce lot ne justifie pas d’ajouter des tuiles au solveur entier.

## Parité et reproduction

Les bornes sont comparées à l’oracle CPU indépendant sur une grille
17×19×33 : cases extrêmes, densité seule, vitesse signée hors support,
`dt=0`, NaN de bord, croissance, contraction, reset et transport.
Résultat **PASS**, transport bit-identique. Aucun texel de bord ni lane
inactive ne contourne une barrière de groupe.

Sur 64×64×128, Torche et jet sont chacun préparés à nouveau pour chaque
chemin, mêmes gains/caméra/source/seed et 120 sous-pas de 1/120. Résultat :
écart maximal **0** sur la flamme et les quatre canaux du dye, zéro valeur
non finie et zéro erreur GPU rapportée. Cela préserve les observations
antérieures ; ce n’est pas une nouvelle calibration esthétique.

La [fixture](../scripts/fixtures/flame-field-gpu.html) propose maintenant des
boutons explicites : mesurer, attribuer le coût, comparer les trois supports,
vérifier les bornes et comparer Torche/jet. Aucun readback par frame.
Ouvrir `/scripts/fixtures/flame-field-gpu.html?edge=1` pour les blocs partiels,
ou sans paramètre pour les mesures 64×64×128. Les résultats JSON apparaissent
dans `#report`. Le [script de preuves](../scripts/fixtures/flame-domain-probes.mjs)
reste exécutable depuis la fixture ; `benchmarkFlameDomain` accepte désormais
`scenario`, `iterations` et `rounds`.

La synthèse des valeurs réellement lues dans le DOM est conservée dans
`artifacts/flame-f6-cost-followup/observed-summary.json` (ignoré par Git).
Ce fichier est une transcription des résultats, pas un téléchargement brut.
L’export blob par l’outil navigateur a expiré et a été retiré de la fixture.

## Vérifications

Sous Node **22.16.0**, `npm run validate:project` **PASS avant modification**,
code 0. TypeScript **PASS** après le passage aux barrières de groupe.
Build de la fixture **PASS** ; campagnes GPU décrites ci-dessus **PASS en
parité**, **FAIL en gate de coût**.

Clôture : `npm run validate:project`, `npm run typecheck` et `npm run build`
**PASS après modification**, chaîne terminée avec le code 0. Le build signale
l’avertissement des chunks > 500 kB. Les checks de mouvement rigide passent
dans les chaînes statiques. Les quatre liens locaux de ce rapport sont
vérifiés. Les empreintes SHA-256 des quatre sources de campagne sont dans
`artifacts/flame-f6-cost-followup/source-identity.json` ; elles décrivent
l’état de clôture, sans attester une matrice GPU sur un commit.

Non exécutés : Windows/Chrome/Edge/NVIDIA, matrice 8×2, qualification physique,
calibration des gains, benchmark du frame complet, Slang et F6b. Aucun commit,
publication ou paquet livrable ; le manifeste n’est pas régénéré.

## Campagne archivée automatiquement — 9 octobre 2026

La reprise ajoute un lanceur reproductible, sans changement du solveur :

```bash
portly status --json
npm run flame-field:campaign -- --url http://127.0.0.1:5199
```

Le serveur doit être géré par Portly ; le lanceur n'en crée pas.
Chrome visible est le défaut ; `--headless` décrit une autre condition.
Sortie horodatée sous `output/playwright/flame-field/`, ou dossier `--out`.
Les readbacks se produisent seulement dans ces phases explicites, une page
et un device à la fois, hors de la scène de l'utilisateur.

Cinq phases : champ 16×16×32, bornes 17×19×33, bornes 64×64×128, parité
Torche/jet et coût des trois supports. Résultats bruts, captures et logs
sont conservés par phase. Torche/jet compare les bits des Float32 décodés
et leurs SHA-256 ; ce ne sont pas tous les octets natifs des textures RGBA16F.
Les sources runtime et fixtures sont identifiées avant/après. Sources
modifiées, GPU fallback ou non confirmé, phase manquante, erreur GPU/navigateur
ou nettoyage non confirmé interdisent le GO. Médianes et verdict sont
recalculés depuis les 18 séries brutes par support, sans faire confiance
au champ `accepted`. Le test de ces refus rejoint `flame-field:behavior`.

Codes : **0** si parité et coût passent, **2** si parité PASS / coût NO-GO,
**1** si exécution ou preuve invalide. Chaque phase désactive les effets,
détruit moteur et device dans le nettoyage ; une erreur reste dans le rapport.

Rejeu Chrome 154 visible / Apple Metal-3 non fallback / Node 22.16.0 :
parité PASS, cinq nettoyages confirmés, aucune erreur GPU/navigateur dans
le run final. Neuf séries alternées de 80 soumissions par chemin/support :

| Support | Dense | Bornes + sous-boîte | Ratio |
| --- | ---: | ---: | ---: |
| Localisé, immobile | 0,164 ms | 0,199 ms | 1,214× |
| Localisé, vitesse (3, 6, −2) | 0,131 ms | 0,181 ms | 1,381× |
| Plein | 0,132 ms | 0,254 ms | 1,915× |

**NO-GO**, code 2, rollback dense maintenu. Rapport brut :
`output/playwright/flame-field/reprise-2026-10-09-r2/report.json`.
Sources + fixtures `54ed80c1593685a5…`, runtime `f242a0e89bb6033f…`.
Temps incluant l'encodage CPU et la fin de queue ; ni timestamps GPU isolés,
ni baseline FPS, ni attestation desktop. Les résultats précédents restent
attachés à leurs sources et conditions.

La première tentative, conservée dans `reprise-2026-10-09/`, a réussi le
champ petit puis s'est arrêtée sur un HTTP 404 d'icône. La fixture reçoit
une icône autonome ; le run suivant est complet. Il ne remplace pas un
refus de performance par un essai choisi.

Suite : établir le contrat de couverture d'une collecte amortie dans les
passes existantes, puis comparer son coût complet. F6b, Windows/NVIDIA,
frame complet, calibrage visuel et qualification physique restent non exécutés.
