# R2 — reconstruction de la température du jet

Le **12 octobre 2026**, une reconstruction quadratique avec huit échantillons
RGBA16F filtrés est testée exclusivement dans une fixture de développement.
**NO-GO de promotion** : le gain visuel est faible, le grain Safe demeure et
aucun gain de frame complète stable n’est établi. Le runtime, le défaut et les
formats restent inchangés sur **c9f0/4465**.

## Hypothèse et portée

Les essais de décalage du rayon avaient été refusés ; le filtre manuel lisse
l’image sans créer le détail transporté manquant. Cette expérience porte sur
la température échantillonnée par le rendu, et non sur la reconstruction du
champ de durée de vie R32F à 27 chargements précédemment refusée pour son coût.

Trois poids B-spline positifs sont calculés par axe. Les deux premiers sont
regroupés en un échantillon linéaire à position pondérée ; le troisième reste
au centre d’un texel. Le produit des deux positions sur trois axes donne huit
échantillons matériels filtrés. Les positions sont bornées comme dans la
référence quadratique locale. Aucune loi de combustion ni unité physique n’est
ajoutée. Aucun code ni asset externe n’est adapté.

Les variantes remplacent uniquement la composante température du sample
volumétrique partagé, à 50 % ou à 100 %. La composante densité, son gain de
fumée calculé avec la température d’origine, le fuel et l’âge restent ceux du
shader d’origine. La température remplacée peut aussi agir sur les termes de
diffusion qui la consomment ; ce n’est donc pas un réglage d’émission isolé de
tous les autres termes de shading. Coarse occupancy, seuil de déplacement par
la vitesse, cadrage, exposition, pas du rayon et bruit de départ sont conservés.

## Contrôles réellement exécutés

| Phase qualifiée | Portée et résultat |
| --- | --- |
| Calcul | Grille 16×16×32 ; constant, affine, périodique et impulsion ; 37 positions par champ, dont frontières et coordonnées extérieures. 148 vecteurs / **592 comparaisons scalaires** avec une somme CPU indépendante de 27 texels quantifiés en half. PASS. Erreur absolue maximale observée 0,0124923, dans la borne `0,002 + 0,0025 × abs(référence)`. |
| Look | Safe 64×64×128 et Équilibré 80×80×160 ; jet chargé à 1, 3 et 8 s ; trois variantes, deux fonds, quatre seeds, répétitions, contrôle chaleur nulle, rollback et plate vide. **216 PNG** 1280×640 reçus et rehashés, **36 A/A et 12 rollbacks exacts**, 12 contrôles d’émission efficaces. |
| État | Sept champs niveau 0 : velocity A/B, dye A/B, flame A/B/source. **42 paires de hashes** identiques avant/après les six états ; temps simulé conservé. Payloads volumiques bruts non archivés. |
| Ressources de capture | Deux textures scratch allouées puis détruites par état ; maximum 15,625 MiB. Le callback d’animation et le sample d’origine sont restaurés dans les `finally`. |
| Coût | **960 frames / 32 fenêtres**, deux sous-pas fixes par frame, quatre répétitions par profil. Deux fenêtres d’origine encadrent chaque paire de candidats. Ordre inversé une répétition sur deux ; mêmes sept champs après les fenêtres. Compteurs mémoire identiques entre les fenêtres d’origine et aux deux extrémités. |

Chrome visible, WebGPU non fallback, macOS/Apple Metal, fixture locale 5199.
Les 12 planches de comparaison ont été inspectées visuellement ; les 216 PNG
ont tous été décodés par le lecteur indépendant. Le contrôle CPU tolère la
précision du filtre matériel et la quantification RGBA16F observées sur cet
adaptateur ; il n’établit pas une borne universelle.

## Résultat visuel et coût

À 100 %, sur fond sombre, le Laplacien moyen baisse de **4,68 à 6,37 %** en
Safe et de **0,49 à 2,42 %** en Équilibré. La contribution lumineuse moyenne
mesurée en pixels 8 bits baisse d’environ **1,0 à 1,5 %**. Ce lissage modeste
ne supprime pas les motifs granuleux Safe ; les captures Équilibré gardent leur
aspect doux sans gain clair de langues fines. Sur fond clair, les différences
sont très discrètes. La mesure Laplacienne mélange grain et vrai détail : elle
ne constitue pas un score artistique. La variation des seeds à champs figés
ne mesure pas une animation de la simulation.

| Profil | Origine | Mélange 50 % | Quadratique 100 % |
| --- | ---: | ---: | ---: |
| Safe | 2,831 ms | 2,928 ms | 2,745 ms |
| Équilibré | 16,356 ms | 17,103 ms | 16,989 ms |

Ces valeurs sont les médianes des moyennes par fenêtre du **span de queue**,
du marqueur avant au marqueur après la frame entière. Elles incluent les trous
de soumission ; ce ne sont ni des durées GPU actives pures ni des FPS de l’app.
Le ratio du quadratique complet à l’origine encadrante varie de 0,788 à 1,165
en Safe et de 0,986 à 1,068 en Équilibré. La dispersion empêche de revendiquer
un gain stable. Aucun SLA natif n’est qualifié par cette mesure.

## Corrections du protocole et reçus

Le premier pilote de capture (`tmp_ba89ed37`, code 0) produit des variantes
identiques : changer une propriété Fn avec `needsUpdate` réutilise le programme
précédent dans ce montage. **Ce pilote est exclu du verdict de look.** La fixture
attribue ensuite une clé de programme distincte par variante et restaure la
méthode d’origine. Le pilote R2 (`tmp_1ed5a434`, code 0), le contrôle chaleur
nulle et les rollbacks attestent que le shader expérimental est utilisé.
Cette correction ne modifie pas le cache du runtime livré.

La première chaîne complète (`tmp_05c88d96`, code 1) passe le probe courant et
les six captures, puis échoue sur l’égalité mémoire du coût. Le diagnostic
`tmp_de5c5481` (code 1) conserve 360 frames et montre que les **35 programmes**
restent constants, tandis que leur taille déclarée gagne **5 143 octets** avec
le candidat puis revient à l’origine. Les autres compteurs sont identiques.
Le protocole initial comparait deux shaders différents à ses extrémités.

Le protocole v2 commence et finit avec le shader d’origine :
`tmp_f7d24b77`, **code 0**, 960 frames et lecteur indépendant PASS. Les deux
échecs et leurs scripts sont conservés ; leurs timings ne sont pas réutilisés
comme preuve qualifiée. Les captures valides de la première chaîne gardent
leurs propres empreintes de protocole. Le probe courant est `probe-r2`.

## Preuves et suite

Rapports et lecteurs :

- [Probe courant](../output/playwright/jet-temperature-reconstruction-2026-10-12/probe-r2/review.json).
- [Captures](../output/playwright/jet-temperature-reconstruction-2026-10-12/capture-full-r1/review.json).
- [Coût v2](../output/playwright/jet-temperature-reconstruction-2026-10-12/cost-r2/review.json).
- [Planche Safe à 3 s](../output/playwright/jet-temperature-reconstruction-2026-10-12/capture-full-r1/contact-safe-360-050508.png), ordre origine / mélange 50 % / quadratique 100 %.
- [Reçus et versions des scripts](../artifacts/jet-temperature-reconstruction-2026-10-12/operations/).

La prochaine hypothèse locale est de distinguer l’effet de la densité et de son
déplacement par la vitesse sur les mêmes états figés, avant toute modification
du transport. Une amélioration retenue demandera ensuite une séquence et sa
qualification native. Le grain, les langues fines, la qualification des scènes
complètes, le cache natif, le coût des autres options et Windows restent ouverts.

Non exécutés pour ce candidat : séquence animée complète, UI/native, cinq profils
runtime, exports, réimport GPU, Windows/NVIDIA et validation physique. Aucun
nouveau build du runtime n’est nécessaire : ses 358 fichiers et son build
c9f0/4465 restent identiques. La validation projet avant/après, la provenance et
le manifeste sont reçus dans les opérations de cette tranche.
