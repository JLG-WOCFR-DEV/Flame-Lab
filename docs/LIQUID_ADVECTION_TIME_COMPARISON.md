# Comparaison du transport MAC à temps simulé cible

`scripts/liquids/compare-liquid-advection-time.mjs` compare par défaut les modes
`semi-lagrangian-v1` et `maccormack-bounded-v1` sur la fixture réactive 64 × 48.
Il peut aussi exécuter un seul mode. Il utilise la campagne thermique existante,
un allumeur constant à 5 000 W par défaut et des sous-pas explicites. Le serveur doit déjà tourner sous Portly.
Chaque rejeu réinitialise la scène. Les commandes restent identiques jusqu'au
checkpoint `heated` : allumeur à `(x ; 0,18 m)`, rayon `0,12 m`, sans eau ;
`x=1 m` et une seule source par défaut.
La campagne exécute ensuite deux sous-pas `igniter-off` pour ses contrôles,
sans entrer dans la comparaison de l'état chauffé.

```sh
node scripts/liquids/compare-liquid-advection-time.mjs \
  --url http://127.0.0.1:5199/ \
  --target-seconds 1.5 \
  --max-steps 256 \
  --out artifacts/liquids/advection-time-example
```

Le dossier `--out` doit être nouveau. La cible par défaut est 1,5 seconde ;
`--max-steps` accepte 3 à 6 000 et transmet au runner un plafond explicite de
`max(1200,max-steps)` sous-pas par phase. `--fixture` désigne une scène
`reactive-v1` 64 × 48 ; les coordonnées `--igniter-x` et `--igniter-y` doivent
être finies et dans son domaine. `--igniter-radius` est dans `[0,005 ; 0,25]` m
et `--watts` dans `(0 ; 5000]` W. Leurs défauts sont la fixture historique,
`x=1`, `y=0,18`, rayon `0,12 m` et `5000 W`. `--mode` accepte `both` (défaut),
`semi-lagrangian-v1` ou `maccormack-bounded-v1`. Les replays miroir ci-dessous
ne changent que l'abscisse de l'allumeur, de ± une maille (`dx=0,03125 m`) :

```sh
node scripts/liquids/compare-liquid-advection-time.mjs \
  --url http://127.0.0.1:5199/ --target-seconds 1.5 --max-steps 256 \
  --mode semi-lagrangian-v1 --igniter-x 0.96875 \
  --out artifacts/liquids/advection-mirror-left
node scripts/liquids/compare-liquid-advection-time.mjs \
  --url http://127.0.0.1:5199/ --target-seconds 1.5 --max-steps 256 \
  --mode semi-lagrangian-v1 --igniter-x 1.03125 \
  --out artifacts/liquids/advection-mirror-right
```

`--igniter-spread` vaut zéro par défaut. Une valeur positive répartit la
puissance totale sur **quatre** commandes de même rayon et de puissance
`watts/4`, avec les centres `x−span/2+k·span/3` pour `k=0…3` et les IDs
201…204. Le span doit être fini, positif ou nul, et ses deux extrémités doivent
rester dans le domaine. Chaque rapport enfant conserve `igniterCommands` ; le
comparateur vérifie exactement ce tableau, la puissance, la fixture et son
hash, en plus des positions et du mode actif.

Étude proposée sur la fixture de petit bac déjà validée : lancer **séparément**
`--igniter-spread 0` et `--igniter-spread 0.02`, avec la même fixture, le même
rayon `0,01 m`, le même centre `(0,16 ; 0,0325 m)`, la même puissance totale
`100 W`, `--target-seconds 5`, `--max-steps 3600` et le mode
`semi-lagrangian-v1`. Chaque run exige un dossier `--out` distinct. La
répartition modifie la distribution spatiale de chauffe, même si le total
nominal reste 100 W ; elle ne garantit ni la même énergie absorbée par chaque
phase, ni une combustion, ni un élargissement de flamme. Garder le rayon
constant évite de confondre étalement et changement de support gaussien.
L'exécution du 28 septembre est dans
`artifacts/liquids/resolved-source-2026-09-28/` : à 5 s, la largeur RMS
horizontale passe de 3,97 mm à 5,09 mm et l'aire à au moins 600 K diminue.

```sh
node scripts/liquids/compare-liquid-advection-time.mjs \
  --url http://127.0.0.1:5199/ \
  --fixture scripts/liquids/fixtures/finite-fuel-5ml-resolved.json \
  --mode semi-lagrangian-v1 --target-seconds 5 --max-steps 3600 \
  --watts 100 --igniter-x 0.16 --igniter-y 0.0325 \
  --igniter-radius 0.01 --igniter-spread 0 \
  --out artifacts/liquids/resolved-source-center
node scripts/liquids/compare-liquid-advection-time.mjs \
  --url http://127.0.0.1:5199/ \
  --fixture scripts/liquids/fixtures/finite-fuel-5ml-resolved.json \
  --mode semi-lagrangian-v1 --target-seconds 5 --max-steps 3600 \
  --watts 100 --igniter-x 0.16 --igniter-y 0.0325 \
  --igniter-radius 0.01 --igniter-spread 0.02 \
  --out artifacts/liquids/resolved-source-spread
```

Pour chaque mode sélectionné, le comparateur exécute la
campagne avec `N=2` puis `N=max-steps`. Si ces deux états encadrent la cible,
une recherche binaire trouve des nombres de sous-pas adjacents `N` et `N+1`
avec `t_N ≤ T ≤ t_(N+1)`. Un cache évite de rejouer le même `N` pour un mode.
La limite est `ceil(log2(max-steps))+3` replays par mode. Chaque campagne ne
fait des snapshots qu'aux phases explicites ; il n'y a pas de lecture GPU par
frame. Le temps simulé peut évoluer différemment entre les modes parce que le
contrôle CFL recalcule `dt`.

Chaque rejeu garde son `report.json`, `heated.json`, les captures Diagnostic et
Visuel, ainsi que les autres preuves de la campagne sous
`replays/<mode>/heat-<N>/`. `comparison.json` conserve les chemins, les hashes
et tous les contrôles. Un échec numérique, navigateur, shader, délai ou source
arrête la recherche ; les rapports déjà produits restent disponibles. Les
hashes du runtime, de la fixture et du runner doivent rester identiques au
début et à la fin de tous les replays. Le mode demandé doit figurer dans chaque
snapshot, le tableau exact des commandes d'allumage demandé doit figurer dans
la phase et le rapport, et le nombre de sous-pas chauffés doit être exactement
`N`.

## Métriques

La comparaison à `T` interpole **les scalaires déclarés ci-dessous seulement**
entre les deux états qui encadrent la cible. Si `a` et `b` sont ces états,
`m(T)=m(a)+(T-t_a)(m(b)-m(a))/(t_b-t_a)`. L'interpolation n'est ni un pas du
solveur, ni un état GPU reconstruit.

| Champ | Définition et unité |
| --- | --- |
| Centre du gaz sensible X/Y | Barycentre des centres de cellules fluides, pondéré par `gasEnergyJ` ; mètres. L'énergie est relative à 293,15 K. |
| Largeur RMS X/Y | Écart type spatial autour de ce barycentre, avec les mêmes poids ; mètres. |
| Aire à `T_gaz ≥ 600 K` | Nombre de cellules non solides dont la capacité thermique gazeuse est positive et la température atteint 600 K, multiplié par `dx·dy` ; m². |
| Vitesse quadratique moyenne | Moyenne sur cellules non solides de `u_c²+v_c²`, où chaque composante au centre est la moyenne des deux faces correspondantes ; m²/s². C'est un indicateur cinématique, pas l'énergie mécanique. |

La capture Visuel et la capture Diagnostic viennent du **même** état chauffé
le plus proche de `T` pour chaque mode. Le rapport donne son temps réel, son
écart signé `t-T` et son numéro de sous-pas. Les pixels ne sont pas interpolés.
Les captures de deux runs ne sont donc pas forcément à des temps exactement
égaux. Lorsque `--mode both` est choisi, le rapport fournit aussi
`corrected - baseline` pour chaque métrique interpolée. Pour un seul mode,
ce champ vaut `null`. Aucune amélioration de largeur, turbulence, consommation ou
prédictivité physique n'est présumée.

## Limites et statut

La recherche ne couvre qu'un allumeur constant sur la fixture de 5 mL. Le
décalage ± une maille sonde une réponse asymétrique déterministe et ne change
ni la quantité de combustible ni la physique du modèle. La recherche ne
compare pas des commandes dont l'instant d'application varie avec le temps
simulé. Elle conserve les seuils thermiques, l'évaporation, les caps gazeux et
le rendu existants. Un statut `PASS` atteste les contrôles numériques et la
comparabilité des replays ; il ne certifie pas le modèle physique ni un gain
visuel. Les coûts de navigateur et de GPU incluent des relancements complets
à chaque point de recherche.

**Exécution de cette tranche :** script et contrat rédigés ; aucune campagne,
capture, mesure de performance ou validation physique exécutée par cet outil
au moment de sa création. Les résultats d'une exécution ultérieure doivent
être cités depuis son `comparison.json` et ses rapports enfants.

## Exécution du 27 septembre 2026

Job Portly `tmp_97400ae2` réussi : 20 replays, 409/409 contrôles, cible 1,5 s,
plafond 256 sous-pas. [Rapport](../artifacts/liquids/advection-time-2026-09-27/comparison.json)
et [comparaison visuelle](../artifacts/liquids/advection-time-2026-09-27/comparison.html).

La capture référence est à 1,500848293 s (211 sous-pas), la capture corrigée
à 1,499278188 s (234 sous-pas). La vitesse quadratique moyenne interpolée
passe de 0,187900 à 0,250172 m²/s² ; la largeur thermique RMS horizontale
de 0,122990 à 0,121156 m. Cela ne montre pas un élargissement de la flamme.
Le panache reste centré dans ces captures. Ni mouvement temporel complet,
ni turbulence, ni ressemblance supérieure à Fire-X ne sont établis.
