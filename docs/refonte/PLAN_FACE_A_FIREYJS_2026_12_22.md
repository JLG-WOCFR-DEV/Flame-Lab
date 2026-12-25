# Faire mieux que FireyJS

> **Plan archivé.** L’ordre de travail est désormais dans la [feuille de route unique](ROADMAP.md). Ce document reste la référence pour le détail des lots.

**22 décembre 2026** · Complète la [feuille de route du 20 décembre](ROADMAP_FLAME_LAB_2026_12_20.md) et en change l’ordre. Les effets restent visuels. Rien de ce plan n’est encore livré, sauf mention contraire.

## Le constat

[FireyJS](https://github.com/maxliebscher/FireyJS) 0.2.0 a été publié le 21 décembre 2026 : 32 scènes de feu, de métal, de lave et de propulsion pour Three.js, en WebGPU et WebGL 2, sous licence MIT. Lecture du code et captures du site public faites le 22 décembre, dans Chrome headless sur le Mac mini M4, à côté des nôtres (`artifacts/refonte/FIREYJS/`).

**Il gagne sur l’image. Nous gagnons sur le geste.** Son feu est un volume procédural piloté par une horloge : on tourne autour, on règle des curseurs, on remonte le temps. On ne peut allumer ou éteindre au clic que dans deux scènes, la forêt et la ville. Notre feu est un fluide simulé : l’eau, le souffle, le bois et les obstacles le changent vraiment.

| | FireyJS | Flame Lab | Écart à combler ou à creuser |
|---|---|---|---|
| Bois et braises | Fissures étroites, cendre, lit de charbon, bûches qui s’affaissent | Cylindres lisses, tranches en cible, plaques lumineuses | **Gros retard** |
| Forme des flammes | Nappes fines et langues détachées | Colonnes granuleuses, surtout sur les bûches qui se consument | **Gros retard** |
| Décor | Lac, atelier, bureau, cour : le feu y a une échelle | Fond noir par défaut, décors en option | Retard |
| Bougie | Cire translucide, bassin liquide, base bleue | Socle opaque, flamme isolée | Retard |
| Variété | 32 scènes | 13 recettes | Ne pas courir après le nombre |
| Agir sur le feu | Curseurs, 2 scènes cliquables | Eau, souffle, bûche ajoutée, étincelle, sorts, essence, palette, papier | **Avance à montrer** |
| Durée de vie | Le feu de camp se consume seul, puis s’éteint | Le feu se nourrit, se ravive et s’éteint selon les gestes | **Avance à montrer** |
| Créer et sortir | Photo PNG, lien partagé | Photo, clip, planche animée, scènes sauvegardées, annuler/rétablir, musique | Avance |
| Se faire connaître | Bande-annonce sonore, galerie cliquable, paquet npm, exemple minimal | Rien de comparable | Retard |

## La cible

**Un feu aussi beau que le sien, mais qu’on allume, nourrit, ravive et éteint soi-même.** La scène de preuve est le foyer : une image fixe doit soutenir la comparaison avec son feu de camp et son lit de braises, puis le visiteur doit pouvoir faire ce que FireyJS ne permet pas.

## Ordre de travail

### 1. Bois et braises · C187 · en premier

**Livré le 22 décembre 2026 sur le foyer expérimental, bois retenu par l’utilisateur** ([journal](journal/C187.md)).

Le plus gros écart, et la condition pour que nos gestes donnent envie.

- Écorce avec un vrai relief, fibres dans l’axe, bouts sciés décentrés et fendus.
- Charbon en écailles : fissures sombres et étroites, lueur seulement au fond, pilotée par la chaleur déjà calculée par cellule.
- Cendre pâle et mate sur les faces tournées vers le haut, là où le bois est épuisé.
- Lit de charbon et de cendre sous les bûches, cercle de pierres.
- **Accepté si** le gros plan à 8, 60, 180 et 240 s tient à côté de ses braises, sans moiré en vue large, pour au plus 0,5 ms de plus en Équilibré.

### 2. Flammes en nappes · C188

**Livré le 22 décembre 2026 et retenu par l’utilisateur sur le foyer expérimental, Bois et Brasier ; sur la Torche depuis le 23 décembre, image à juger ; au bouton ailleurs** ([journal](journal/C188.md)).

Une flamme réelle brille surtout sur une couche mince, là où le gaz rencontre l’air. FireyJS intègre cette couche de façon exacte entre deux échantillons du rayon ; elle reste donc nette même avec peu d’échantillons. Notre rendu colore tout le volume chaud, puis ajoute du bruit : d’où le grain.

- Essai derrière une bascule : ajouter cette couche à partir de nos champs simulés de combustible et de chaleur, et baisser d’autant le bruit.
- Chercher d’abord la cause du grain sur les bûches qui se consument : cellules émettrices trop petites, ou bruit trop fort sur une source mince.
- **Accepté si** le mouvement est préféré sur Bois, Torche et Brasier, pour au plus 10 % de coût de marche en plus. Les références C37 sont refaites seulement après ton accord sur l’image.

### 3. Un décor de nuit pour le foyer · C201

**Livré le 22 décembre 2026 et retenu par l’utilisateur : d’office avec « Bûches qui se consument », au choix ailleurs** ([journal](journal/C201.md)).

Un seul décor, très soigné : sol de terre et d’herbe éclairé par le feu, lisière et relief lointains, ciel sombre. Il donne l’échelle et la profondeur qui manquent au fond noir. Le fond noir reste disponible.

### 4. Le Foyer devient l’accueil · C172

**Accueil livré le 23 décembre 2026 : l’app s’ouvre sur les bûches, dans la clairière** ([journal](journal/C172.md)).

- « Ajouter une bûche » est fait ([C176.2](journal/C176.md)), ainsi que le souffle sur les braises (C176.3).
- La première minute est guidée depuis le 23 décembre : souffle, bûche, eau, puis la cabane ; l’ouverture est plus courte ([C206](journal/C206.md)). Texte et rythme à juger par l’utilisateur.
- Les bûches qui se consument sont la scène par défaut depuis le 23 décembre, à la demande de l’utilisateur.

### 5. La bougie en gros plan · C202

**Livrée le 23 décembre 2026, image à juger par l’utilisateur** ([journal](journal/C202.md)).

Cire translucide, bassin qui reflète la flamme, mèche courbe, base bleue. Petite scène, gros effet, et le souffle peut l’éteindre pour de vrai.

Depuis C207, elle fond, coule et se consume jusqu’au bout, la flamme tient sur sa mèche et la lumière se diffuse dans la cire ([journal](journal/C207.md)). Image et durée à juger par l’utilisateur.
Depuis C208, elle éclaire sa table, ses objets et le mur, avec des ombres qui suivent la flamme ([journal](journal/C208.md)). Image validée par l’utilisateur le 23 décembre.

### 6. Une propagation qu’on combat · C203

**Livrée le 23 décembre 2026, image et difficulté à juger par l’utilisateur** ([journal](journal/C203.md)).

Sa forêt et sa ville impressionnent, mais sur une grille simplifiée. Notre Cabane brûle et s’effondre selon son bois. L’éclairer correctement, lui donner la matière de l’étape 1, et en faire un jeu clair : la sauver avec l’eau.

Depuis C209, elle se casse en morceaux qui tombent, avec braises, cendre et choc sourd ([journal](journal/C209.md)). Image et son à juger par l’utilisateur.

### Lot ajouté · C210, d’après de vraies flammes

**Livré le 24 décembre 2026, image à juger par l’utilisateur** ([journal](journal/C210.md)). Demandé par l’utilisateur : Bûches, Feu de bois, Brasier et Cabane rapprochés de douze films de bois qui brûle.

### 7. Se montrer · C204

**Livré le 24 décembre 2026, film à juger par l’utilisateur** ([journal](journal/C204.md)). Le composant attend une demande.

- Ouverture directe sur le Foyer, première image la plus rapide possible, mesurée avant et après.
- Lien partagé qui rouvre le cadrage et les réglages.
- Bande-annonce sonore de 30 s tournée avec les gestes, à partir des prises rejouables (C192).
- Un composant réutilisable dans une page Three.js seulement si quelqu’un le demande.

### Lot ajouté · C211, quatre gestes à refaire

**Livré le 24 décembre 2026, image à juger par l’utilisateur** ([journal](journal/C211.md)). Repérés pendant le tournage de la bande-annonce : l’eau, les poudres, « Faire sauter » et la vapeur de la cabane.

### Lot ajouté · C212, la Tornade et l'Explosion

**Livré le 24 décembre 2026, image à juger par l’utilisateur** ([journal](journal/C212.md)). Dernier point faible relevé pendant le tournage.

### Lot ajouté · C213, allumer le feu soi-même

**Livré le 25 décembre 2026, image et son à juger par l’utilisateur** ([journal](journal/C213.md)). C’est l’étape C176.1 : on peut maintenant allumer, nourrir, raviver et éteindre le feu.

## Ce que je ne propose pas

- **Fusées, soudure, lave, coulée de métal.** Ce serait courir après son catalogue. Le brûleur à gaz est la seule exception envisageable plus tard : simple, bleu et beau.
- **Remplacer notre simulation par du procédural.** Elle porte tout ce qui nous distingue.
- **Copier son code ou ses textures.** La licence MIT le permettrait avec mention, mais nos champs sont différents et une copie nous ferait lui ressembler. Les principes sont repris, écrits pour notre moteur.

## Comment juger

Même cadrage, même taille, notre image à côté de la sienne, à chaque étape. Puis une question simple : laquelle a-t-on envie de toucher ? Les performances se mesurent sur nos bancs ; celles de FireyJS n’ont pas été mesurées dans des conditions comparables et ne sont donc pas citées.
