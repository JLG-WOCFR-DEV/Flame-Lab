# Petits défis visuels

Le panneau Défis propose trois scènes jouables dans Volume3D. Ses conditions sont évaluées sur les états CPU d’émetteurs existants, aux pas de simulation de 1/120 s. Il ne lit jamais le volume GPU pour juger un résultat. Aucune condition ne décrit une combustion ou une extinction physique.

## Les trois parcours

| Défi | Scène et condition |
| --- | --- |
| Allume les trois bûches | Variante jouable du foyer Bois : trois cylindres intégrés, horizontaux et indépendants. Chacune doit avoir réellement démarré sa séquence CPU et une enveloppe active. Les allumages sont retenus pendant la tentative. |
| Éteins visuellement le foyer en moins de 10 s | Les trois bûches brûlent pendant deux secondes de préparation. Le compteur démarre ensuite ; chaque source doit avoir reçu le geste Eau, son enveloppe être arrêtée et la chaleur prescrite de ses braises être revenue à 0,03 ou moins, avant le pas 1 200. Dix secondes exactes échouent. |
| Brûle la caisse sans allumer la théière | Un cube et une théière intégrés, avec réserves visuelles finies. La caisse doit avoir démarré puis épuisé sa réserve. Tout allumage de la théière, même bref puis arrêté, fait échouer la tentative avant de considérer la réussite de la caisse. |

La recette Bois existante comporte quatre bûches et un allumage global : elle reste inchangée. La variante du défi permet de viser et d’allumer trois objets distincts. Leurs réserves durent trente secondes ; le foyer du défi Eau refroidit ses braises prescrites avec une constante de 0,5 s. Cela laisse le temps de viser les trois sources sans confondre arrêt de source et fin de la lueur des braises. Le gaz et la fumée peuvent encore se dissiper après la réussite.

Les scènes partent des contrôles par défaut, avec le profil de qualité choisi, à temps zéro et en pause. Elles n’ont aucun fichier d’asset supplémentaire. Un chargement est une transaction de scène : les anciennes références restent dans l’historique ; Annuler permet de revenir à la scène précédente, avec les règles habituelles de restauration des champs. La préparation des interactions et du suivi reste sous le verrou de cette transaction, avant de déclarer la scène prête ; une erreur restaure la scène précédente.

## Jouer et conserver sa progression

« Jouer » prépare une scène ; « Commencer » lance la tentative. La bibliothèque et le panneau se replient pour laisser la place aux objets. Le compteur reste visible et le panneau peut être rouvert. Pendant la mise en route du défi Eau, attendre le départ du compteur avant de viser avec l’Eau. Le temps suit la simulation affichée : la pause n’en consomme pas.

Une modification des réglages d’un émetteur, des objets ou de leurs transformations interrompt la tentative. Le mouvement de caméra reste libre. Le retour en arrière de l’horloge et l’absence d’un état nécessaire annulent aussi la tentative. Le suivi compare les transformations à un millionième d’unité pour tolérer uniquement la normalisation répétée des quaternions lors d’un restore, sans changer les transformations rendues.

Seuls les meilleurs temps de réussites sont conservés dans `flame-lab:challenge-progress:v1`, pour les trois identifiants connus. Les valeurs sont des nombres entiers de pas, strictement bornés ; les versions, IDs et nombres corrompus sont refusés. Si localStorage est indisponible, la session reste jouable. Le suivi reste monté et enregistre les réussites en Présentation, même lorsque le panneau est masqué. Une importation, un rechargement ou un undo ne réactive pas une tentative depuis le document de scène. Une nouvelle tentative vide ses compteurs locaux, sans retirer les réussites déjà acquises.

La réussite affiche un petit accent vert avec une animation de 0,28 s, supprimée avec `prefers-reduced-motion`. Le panneau se parcourt au clavier ; Échap le referme et remet le focus sur son résumé. Sa hauteur suit le viewport réel, y compris après le retour à la ligne de la barre sur un écran étroit.

## Runtime et conservation

L’observation examine au plus trois sources, après la dose d’Eau et l’avancement des réserves CPU existants. Elle n’ajoute aucune texture, aucun volume, aucune résolution atomique, aucun dispatch et aucun readback de simulation. L’interface prélève un DTO CPU cinq fois par seconde. Hors tentative active, l’observateur revient immédiatement.

Les tentatives sont privées à la session moteur. Le bake intramoteur conserve le suivi et son compteur de série avec les autres compagnons CPU ; le replay hors ligne n’attribue aucune réussite. Le document/autosave 11, le bundle 2, la configuration 1 et l’API10 restent inchangés.

Un défaut de présentation préexistant est corrigé dans ce lot : convertir le matériau unique d’une primitive à plusieurs groupes en tableau de matériaux laissait ses faces non sélectionnées sans matériau. Les groupes conservent maintenant le matériau original avant remappage des faces sélectionnées. La géométrie d’origine, ses positions et ses catalogues de source/collision ne sont pas modifiés ; la copie de présentation est libérée au démontage. Un raycast réel CPU sur une face non sélectionnée couvre cette régression.

Les preuves natives et refus de harnais sont conservés dans `artifacts/plan-codex-2026-10-16/4.8/`. Les tests CPU sont `npm run challenges:behavior`, avec les véritables catalogues des primitives et la normalisation du document. Les parcours Chrome incluent des gestes au pointeur, l’échec de la théière, le rechargement, le mouvement réduit, le retour arrière après refus de préparation et deux fenêtres de dix secondes. Les vérifications finales de bake, d’anciens A/A, du projet et du build sont documentées dans le journal du lot ; ces preuves ne qualifient pas Windows/NVIDIA ni la physique.
