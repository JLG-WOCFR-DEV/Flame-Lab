# Durée de vie des flammes et éclairage figé en pause

Le build **5213/602d** conserve maintenant l'éclairage de source et de geste
lorsque la simulation est en pause. La campagne native Torche/Jet animé,
Safe/Équilibré, reçoit et relit **304 PNG et 152 paires A/A exactes**.
Une campagne distincte mesure **24 fenêtres et 11 507 intervalles rAF**.
Ces preuves qualifient la répétabilité des images et les mesures dans leur
protocole. Le look, le mouvement à vitesse normale et le coût en plein viewport
restent ouverts ; aucune option expérimentale n'est promue.

## Correction et preuve rouge/verte

Avant la correction, après la coupure de source et à temps simulé constant,
le premier retour de luminosité produisait un écart maximal d'un code 8 bits,
1 118 canaux différents. Les A/A internes étaient exacts. Le moteur continuait
à décroître l'intensité de la lampe avec le temps réel en pause.

Le test `scripts/test-volume-paused-lighting.mjs` exerce le véritable appelant
`VolumeFireEngine.start` et la méthode réelle `updateEmitterLighting`, avec
les objets Three.js. Trente frames en pause font échouer l'ancien appelant :
la lampe passe de 2,75 à environ 0,372. Le caller corrigé transmet un delta
nul en pause, pour la source et la lampe de geste. Le test vérifie leur
maintien, la décroissance historique à la reprise et une édition de source
active en pause. C'est une preuve CPU d'état lumineux ; les PNG natifs
apportent une preuve séparée des pixels.

Seul le caller interactif change. Le stepping explicite de bake continue à
fournir son delta, et les décroissances hors pause sont conservées. Le rollback
consiste à rétablir `delta` à ces deux appels. Aucun shader, format ou readback
volumique par frame n'est ajouté.

## Campagne de durée de vie

Chaque recette est lancée dans l'interface native avec son profil fixe,
caméra et exposition conservées, reconstruction d'émission et débruitage
temporel désactivés. Les options expérimentales sont appliquées par l'API de
test : elles ne constituent pas une nouvelle interface persistée.

Chaque couple recette/profil contient huit captures figées : rendu courant,
transmittance explicite, optique de durée de vie, opacité réduite, luminosité
réduite et trois retours. Les trois rollbacks sont exacts. La recette courante
utilise déjà la transmittance ; l'égalité du contrôle explicite n'est donc pas
une comparaison avec un ancien composite.

Trois cycles repartent ensuite à zéro avec une durée de vie de **0,5 / 1 / 2 s**.
Les sorties supplémentaires de chaleur, suies, expansion et shredding restent
à zéro pour isoler ce contrôle. La source est observée aux cibles 1 / 3 / 6 s,
puis l'injection est coupée et les résidus observés après 1 / 3 / 6 s. Deux
phases de chaque cycle ajoutent un témoin de luminosité nulle, sans modifier
l'opacité, suivi d'un retour exact. Chaque cas fournit 38 A/A et 76 PNG.

Le HUD publie toutes les 500 ms. La borne temporelle d'admission reste
`[cible, cible + 0,6 s)` et les temps réellement sauvegardés sont conservés.
Les champs entre cycles ne sont pas identiques au même sous-pas. La différence
avec le témoin est une émission visible après tonemapping, sans unité physique.
Les buffers GPU bruts ne sont pas conservés ; des pixels exacts ne prouvent
pas à eux seuls la conservation de tout l'état du solveur.

## Revue visuelle et décision

Le mode de durée de vie rend le cœur plus opaque, rouge et contrasté, avec
une enveloppe sombre. Safe montre encore des points et bandes marqués dans
les langues. Baisser l'opacité adoucit l'effet ; baisser la luminosité diminue
la lumière sans corriger cette structure. Équilibré est plus continu, avec
des formes larges et peu de détail fin dans les vues reçues.

Les cycles du jet montrent une extension différente avec la durée de vie.
Leur balayage et leurs temps effectifs diffèrent : ce n'est pas une mesure
causale de longueur physique. Après une seconde de coupure, la différence
d'émission visible du jet avec le témoin est nulle dans les six cycles.
La torche conserve un résidu lumineux bas pour L=2 s, absent pour les deux
autres valeurs dans ces captures. Ces observations ne qualifient ni une
extinction physique ni le comportement de la fumée avec ses sorties actives.

**Décision : look non approuvé, défaut conservé.** Il faut encore tester le
mouvement à vitesse normale et les sorties flamme/fumée séparément.

![Optique du jet sur les mêmes phases figées](../artifacts/native-lifetime-look-2026-10-13/visual-review/animated-jet-held-optics.png)

![Durée de vie de la torche, source puis résidu](../artifacts/native-lifetime-look-2026-10-13/visual-review/torche-source-residual.png)

## Coût mesuré et taille du viewport

Deux répétitions par cas encadrent l'option par le défaut avant/après. Chaque
fenêtre dure au moins huit secondes après remise à zéro et trois secondes
simulées de chauffe. Les deux branches sont compilées hors mesure. Aucun
snapshot volumique ou enregistrement vidéo n'a lieu pendant les fenêtres.
Le lecteur recalcule les quantiles depuis les intervalles réellement reçus.

**Le profiler ouvert réduit le canvas.** Les images de look mesurent 879×782
pixels ; les fenêtres de coût mesurent 879×422 en Safe et 879×419 en Équilibré,
DPR 1. La frame entière inclut le profiler dans cette disposition. Il ne s'agit
pas du coût à la taille des images ni d'un benchmark apparié avec Fire Pro.

| Cas | p95 agrégé option (ms) | Ratio intervalle moyen option/défaut encadré | Verdict |
| --- | ---: | ---: | --- |
| Safe / Torche | 18,2 | 0,9998–1,0000 | Six fenêtres conformes aux seuils Safe, dont deux avec option. |
| Safe / Jet | 18,0 | 1,0000–1,0001 | Même verdict Safe, près de la cadence de 60 Hz. |
| Équilibré / Torche | 18,1 | 1,0000–1,0001 | Mesuré, sans SLA. |
| Équilibré / Jet | 18,5 | 1,0320–1,0479 | Intervalles moyens allongés de 3,2–4,8 %, sans promotion. |

Les douze fenêtres Safe passent P50 FPS ≥55 et p95 ≤20 ms ; les quatre fenêtres
Safe avec option passent aussi. La cadence proche de 60 Hz ne permet pas de
conclure à un surcoût GPU nul. Le p99 agrégé du Jet Équilibré avec option atteint
33,4 ms. Les ratios de temps simulé utilisent les endpoints du HUD et leur
incertitude ; ils ne sont pas une horloge GPU indépendante. La baseline
générale de 80 fenêtres du build courant n'est pas qualifiée.

## Traçabilité et suite

- Build : `5213833f2c6ee6a7743ae39590bb6e2806e0135865bf69ae0a95d468a013b085`.
- Sources : `602dbea56b1837b0ae9d1cdddfc9752c14ba80c750b83bb7a7adad28229abdf3` ; 360 fichiers.
- Sorties : `aed7267dacc2ddc38a1d23e10b936218e45174fa6a51295f7ded53d9a010aa3e` ; 61 fichiers.
- Avant modification : `tmp_13236d96`, `validate:project`, exit 0.
- Oracle rouge : `tmp_8a0df863`, exit 1 attendu, caller réel avant correction.
- Oracle vert, `validate:project`, compilation et provenance : `tmp_6b8c0024`, exit 0.
- Images et lecteur : `tmp_4bff264e`, exit 0, `artifacts/native-lifetime-look-2026-10-13/full-r3/`.
- Coût et lecteur : `tmp_658d3220`, exit 0, `artifacts/native-lifetime-look-2026-10-13/cost-r1/`.
- Planches corrigées : `tmp_e8026e09`, exit 0 ; première erreur de sélection de phase préservée.

Le premier pilote et les deux campagnes non acceptées restent conservés.
Le premier replay complet révèle la décroissance de lampe en pause. Le second
passe trois cas puis attend sans succès la sauvegarde après coupure du dernier
jet. Le collecteur attend maintenant le bouton d'émission confirmant le commit
React avant de demander la sauvegarde. C'est une correction de synchronisation
QA, sans preuve d'un défaut de sauvegarde du produit.

La prochaine intention vérifie les effets structurels d'une capture Look :
la réapplication forcée du domaine marque pression/curl comme sales et
réinitialise le film de sol dans le code. Ajouter l'oracle de la méthode réelle
et des hashes GPU explicitement déclenchés avant/après, puis décider d'une
correction séparée. Le constat de lecture n'est pas une preuve de divergence
GPU. Cette vérification précède un nouveau filtre ou une affirmation de champs
conservés. Ensuite : coût en plein viewport, séquences actives à vitesse normale,
réglages persistés avec migrations, puis matrices du défaut courant.

La scène/autosave 9, configuration 1 et bundle 2 sont inchangés. Les matrices
bf4c/fe60 et le cycle 8756/5d71 gardent leurs builds historiques ; Windows/NVIDIA,
les autres profils et les gates R0–R7 restent ouverts.
