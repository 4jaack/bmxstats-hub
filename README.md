# Rider Timed Data

## Essai Vue 3

La branche `test/vue-bmxstats-hub` compile les quatre pages avec Vite. Elle utilise Vue pour l’en-tête et la recherche pilote sur l’accueil, le classement et les fiches pilotes. Les autres vues utilisent encore le JavaScript du site existant.

```sh
npm ci
npm run dev
npm run build
```

Le serveur Vite affiche les pages en local. L’aperçu Vercel sert aussi les API du dossier `api/` et utilise les variables de son environnement Preview. Les fonctions qui importent les chronos continuent d’être planifiées pour le déploiement de production.

Première base de site pour une recherche publique de chronos BMX. La page affiche les événements publiés par l’organisation FFC de Sqorz et prévoit la recherche pilote par nom ou transpondeur.

## État

- La liste des événements vient de `https://our.sqorz.com/json/org/ffc` via `api/events.js`.
- La recherche de pilote est câblée sur la fonction RPC Supabase `search_riders`.
- Les profils et chronos ne sont pas préremplis. Aucun résultat fictif n’est utilisé.
- L’import FFC est planifié une fois par jour. Il revisite les cinq événements les plus récents et traite huit événements historiques par passage jusqu’au rattrapage complet.
- Les compétitions importent `hillTime` (première ligne droite / butte) et `time` (tour complet). Le flux FFC examiné ne donne pas un temps distinct de départ ; cette case reste donc vide.
- Le schéma conserve catégorie et grille de départ pour permettre plus tard des classements comparables par piste.
- L’API publique d’organisation documentée par Sqorz fournit l’index et le détail événement, avec un délai de mise à jour annoncé d’environ 30 secondes. L’import des lignes de résultats et les données d’entraînement restent à raccorder après confirmation de leurs endpoints/champs.

## Déploiement Vercel

1. Importer ce dossier dans un dépôt GitHub.
2. Créer un projet Vercel depuis ce dépôt.
3. Créer un projet Supabase et exécuter `supabase/schema.sql`.
4. Ajouter `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` et un secret aléatoire `CRON_SECRET` dans les variables du projet Vercel.
5. Redéployer le projet.

La clé `service_role` est utilisée uniquement par l’import serveur et ne doit jamais être ajoutée au code public ou à `index.html`.

## Source

- Sqorz FFC : https://our.sqorz.com/org/ffc
- Documentation API : https://docs.sqorz.com/reference/APIs-for-Information-and-Results/
- Sqorz documente les classements d’entraînement au niveau des pistes : https://docs.sqorz.com/reference/Leaderboard-Information/

