# Son procédural du feu

Le lot 4.7 ajoute un accompagnement sonore au viewport Volume3D. Il évoque le feu et la Lance ; il ne calcule ni acoustique, ni combustion. Aucun asset tiers ou chargement réseau audio n’est utilisé.

Le son est autorisé par défaut après le premier geste utilisateur réel, lorsque le moteur est prêt. Aucun `AudioContext` n’est créé avant ce geste. Le bouton « Son activé / Son coupé » reste accessible dans la barre et en Présentation. Le réglage Volume est indépendant du volume du système. La coupure et le volume sont mémorisés dans `flame-lab:fire-audio:v1` ; un stockage refusé conserve le fonctionnement pour la session. Le défaut est une préférence produit explicite, indépendante de celle de mouvement réduit.

## Signal et activité

- Deux buffers mono de deux secondes sont générés une fois à la création du contexte : bruit à sommes d’octaves, approchant un bruit rose, et bruit blanc. Leur moyenne est retirée et leur amplitude est bornée.
- Le grondement filtre le premier entre 45 et 550 Hz. Le souffle de la Lance utilise le second avec un passe-bande autour de 1 600 Hz.
- Les crépitements sont des impulsions de bruit avec attaque courte, décroissance exponentielle, filtre et vitesse variables. Leur calendrier suit une loi exponentielle de taux 2,5 × la somme bornée des activités ; au plus quatre créations par mise à jour et huit impulsions simultanées.
- Les valeurs sont prélevées toutes les 100 ms depuis les enveloppes CPU, dont le miroir CPU de l’enveloppe des matériaux consommables, et l’enveloppe temporelle de la Lance. Fumée froide avec éclat nul, sources sans chaleur et pause sont silencieuses. Il s’agit d’une estimation d’activité, sans inspection du film ou de la chaleur GPU.
- Les gains sont lissés. Le volume initial vaut 0,3 ; le gain maître applique encore un facteur 0,5. Les bips d’interface, survols et frappes ne reçoivent aucun son.

## Suspension et propriété

Un seul contexte appartient au hook du viewport ; deux sources bouclées et les nœuds transitoires sont libérés au démontage. La coupure annule l’automation du gain maître, arrête les crépitements et suspend le contexte. Une reprise asynchrone devenue obsolète est neutralisée. La valeur exposée par `AudioParam.value` peut encore refléter le dernier quantum calculé pendant une suspension ; le test natif exige un contexte suspendu et une horloge audio figée.

Les requêtes contenant une clé de campagne, baseline ou autorun interdisent la création du contexte. Une opération coordonnée, une campagne moteur, un snapshot ou un bake rendent le son inactif ; l’onglet masqué et `pagehide` suspendent aussi le contexte. Après un premier geste ayant effectivement démarré le contexte, la fin d’une opération ou le retour à l’onglet autorisent sa reprise automatique ; la coupure utilisateur reste prioritaire. Aucun readback GPU, ressource de simulation ou réglage de scène n’est ajouté. Les campagnes physiques et Windows ne sont pas qualifiés par ce lot.

Les photos, flipbooks et clips restent visuels. Le clip WebM indique explicitement qu’il est enregistré sans son. Les buffers sonores et le hasard d’ambiance ne sont pas sérialisés et ne participent pas aux bakes déterministes. Documents/autosave 11, configuration 1, bundle 2 et API10 restent inchangés.

## Vérification

`npm run fire-audio:behavior` contrôle les enveloppes, la fumée à température positive mais éclat nul, les préférences corrompues, le stockage privé, le garde de campagne, la corrélation du bruit, la création tardive d’un contexte unique, la borne des impulsions et la destruction pendant une reprise en attente.

`scripts/run-fire-audio-render.mjs` produit cinq WAV de deux secondes avec le véritable `OfflineAudioContext` de Chrome : silence exact, feu faible, feu fort, Lance et mélange. Les échantillons sont finis, le signal reste sous le clipping, et l’activité accrue produit davantage de crépitements. Cela ne constitue pas une approbation subjective du timbre.

`scripts/run-fire-audio-native.mjs` vérifie les gestes réels, les trois scènes de référence, la préférence après rechargement, la Lance tenue puis relâchée, le volume clavier, la barre à 390 px, l’entrée autorun silencieuse et deux mesures de dix secondes. Les scopes et le premier refus QA sont conservés dans `artifacts/plan-codex-2026-10-16/4.7/`. Les parcours natifs de campagne complète et de masquage de l’onglet n’ont pas été exécutés pour ce lot ; leurs handlers sont présents, le lifecycle est contrôlé en modèle.

Références WebAudio consultées : [reprise du contexte](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/resume), [sources de buffers](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/createBufferSource), [rendu hors ligne](https://developer.mozilla.org/en-US/docs/Web/API/OfflineAudioContext). L’implémentation sonore est originale.
