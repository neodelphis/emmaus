# Disponibilités des bénévoles Emmaüs

Application locale permettant aux bénévoles de déclarer leurs disponibilités pour les
périodes de service du **mardi au samedi**, sans créer de compte : chacun reçoit un lien
personnel sécurisé. L'association intervient sur deux sites, **Vairé** et **Les Essarts**.
Chaque site possède son propre planning et ses propres horaires d'ouverture.

Le planning affiche une colonne par jour avec deux listes, **Matin** et **Après-midi**,
un créneau **Repas** et les horaires de chacun. Les disponibilités « toute la journée »
apparaissent sur fond vert dans les deux listes. Le repas suit la pause du midi configurée
pour le site. Seuls les bénévoles ayant déclaré une disponibilité apparaissent dans cette vue : les bénévoles sans réponse n'y sont plus signalés. L'administration reprend
par défaut le dernier site qu'elle a consulté.

L'espace personnel du bénévole ne montre que les jours encore modifiables. Les choix
sont sur une ligne en trois colonnes : **Toute la journée** à gauche, **Matin / Après-midi**
empilés au centre, **Indisponible** à droite. Les horaires des demi-journées sont
préremplis et ajustables. La sélection des périodes affiche deux semaines à la fois,
avec des chevrons pour parcourir les semaines suivantes et revenir en arrière.

La feuille de route fonctionnelle est dans
[`roadmaps/feuille-de-route-initiale.md`](roadmaps/feuille-de-route-initiale.md) et son
suivi de réalisation dans [`roadmaps/version-de-travail.md`](roadmaps/version-de-travail.md).

## Pile technique

| Composant | Technologie |
| --- | --- |
| Base de données | PostgreSQL 16 |
| API | Python 3.12, FastAPI, SQLAlchemy 2, PostgreSQL uniquement |
| Interface | React 18, TypeScript, Vite, Tailwind CSS, Lucide React |
| Courriels locaux | MailHog |
| Orchestration | Docker Compose |

## Démarrage rapide

Prérequis : Docker et Docker Compose.

```bash
cp .env.example .env
```

Le fichier `.env.example` commente chaque variable. Renseignez dans `.env` :

- `POSTGRES_PASSWORD` : un mot de passe solide ;
- `SECRET_KEY` : 64 caractères aléatoires (`openssl rand -hex 32`) ;
- `ADMIN_EMAIL` et `ADMIN_PASSWORD` : identifiants du premier administrateur, créé au
  premier démarrage si aucun compte n'existe encore. Ce compte est automatiquement
  administrateur principal. Le mot de passe doit contenir au moins 12 caractères ;
- `ADMIN_GENDER` : `homme` ou `femme`, utilisé pour le libellé « Connecté » ou
  « Connectée » du premier compte ;
- éventuellement `FRONTEND_URL` (par défaut `http://localhost:8080`).

Puis :

```bash
docker compose up --build
```

| Service | URL |
| --- | --- |
| Interface | http://localhost:8080 |
| Espace bénévole | `http://localhost:8080/b#<jeton>` (lien fourni par l'administration) |
| API et documentation | http://localhost:8000/api/docs |
| MailHog (courriels de test) | http://localhost:8025 |
| PostgreSQL (hôte) | `localhost:5433` |

Le port hôte `5433` évite un conflit avec un PostgreSQL déjà installé sur la machine ;
l'API utilise `db:5432` à l'intérieur du réseau Docker.

Pour arrêter : `docker compose down`. Pour repartir d'une base vide :
`docker compose down -v` (destructif).

Le service Compose `migrate` applique les révisions d'Alembic avant le démarrage de
l'API. Les tests backend construisent aussi le schéma par Alembic et vérifient sa
correspondance avec les modèles. Pour une évolution, créer une révision depuis
`backend/` avec `alembic revision --autogenerate -m "description"` après avoir fourni
`DATABASE_URL` vers une base de développement à jour, puis relire le SQL généré.

Pour repartir d'une base locale neuve au passage à Alembic, ajouter
`EMMAUS_LOCAL_DB_VOLUME=emmaus_db_alembic_data` dans le `.env` local puis relancer
`docker compose up -d --build`. L'ancien volume reste disponible. Si une base
locale contient des données à conserver, sauvegarder puis comparer son schéma
à celui de la révision `0001` sur une base vierge (colonnes, types, défauts,
contraintes et index). Après vérification d'une correspondance exacte, arrêter
l'API puis utiliser `docker compose run --build --rm migrate alembic stamp 0001`.
Ce marquage seul ne transforme aucun schéma.

## Commandes de validation

> **En CI.** Le workflow `.github/workflows/ci.yml` relance automatiquement ces mêmes
> vérifications sur chaque pull request visant `main` : lint et tests backend
> (PostgreSQL de service), lint et build frontend. Une PR rouge ne doit pas être fusionnée.

### Backend

Les tests nécessitent PostgreSQL (aucun repli SQLite). La base `emmaus_test` est créée
automatiquement par le service `db` au premier démarrage.

> **Garde-fou.** La suite supprime et recrée les tables de la base visée par
> `TEST_DATABASE_URL`. `pytest` refuse donc de démarrer (code de sortie non nul) si le nom
> de la base ne se termine pas par `_test`, afin de ne jamais toucher la base de
> développement.

```bash
# Dans le conteneur API (recommandé)
docker compose up -d --wait db
docker compose run --no-deps --build --rm api pytest

# Lint
docker compose run --no-deps --rm api ruff check app tests scripts migrations
```

En local, avec un environnement Python 3.12 et `TEST_DATABASE_URL` pointant vers
`localhost:5433/emmaus_test` :

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
TEST_DATABASE_URL="postgresql+psycopg://<user>:<motdepasse>@localhost:5433/emmaus_test" \
  pytest
ruff check app tests scripts migrations ../docker/production
```

### Frontend

```bash
cd frontend
npm ci
npm run lint
npm run build
```

Pour développer l'interface avec rechargement à chaud, en gardant l'API Docker sur le
port `8000` :

```bash
cd frontend
npm run dev
```

Vite sert l'interface sur http://localhost:5173 et relaie `/api` vers l'API. Les liens
générés utilisent alors `FRONTEND_URL` ; pour qu'ils pointent vers le serveur Vite,
définissez `FRONTEND_URL=http://localhost:5173` avant de démarrer l'API.

### Tests fonctionnels dans Chromium

Avec Docker démarré, depuis `frontend/` :

```bash
npm ci
npx playwright install chromium
npm run test:e2e
```

La commande démarre une pile Compose temporaire, charge les historiques de
démonstration pour les scénarios de propositions et retire la pile à la fin. Les tests choisissent
un mardi modifiable à partir des périodes renvoyées par l'API selon la date du jour
à Paris. Ils vérifient l'enregistrement dans l'espace bénévole et le résultat dans
les vues **Liste** et **Planning** de l'administration.

La CI lance la même commande. Les traces d'échec se trouvent dans `frontend/test-results/`
et sont jointes aux résultats GitHub Actions. Pour en ouvrir une depuis `frontend/`,
utiliser `npx playwright show-trace <chemin-vers-trace.zip>`.

### Données de démonstration

Le jeu de démonstration se charge une fois les migrations appliquées.

Pour peupler la base avec des bénévoles fictifs et afficher leurs liens personnels :

```bash
docker compose exec -w /app api python -m scripts.seed_demo
```

Le script remplace les bénévoles dont l'adresse se termine par `@demo.emmaus.fr`,
crée ou réinitialise les deux comptes administrateurs de démonstration, puis affiche les
liens à ouvrir. Le jeu compte une vingtaine de bénévoles (21 actifs et un désactivé),
répartis entre Vairé et Les Essarts : le samedi de la première période ouverte réunit
15 bénévoles à Vairé et le mercredi en réunit 9 aux Essarts, pour vérifier l'affichage
des journées chargées. Cette densité de 15 par demi-journée et par site est un maximum
que les données de démonstration ne dépassent jamais (vérifié par les tests). Toutes les périodes (historique, période en cours et suivante) sont recalculées
à partir de la date du jour dans le fuseau `Europe/Paris` : chaque exécution décale les
données sur la semaine courante. Les profils couvrent aussi les cas utiles : propositions
issues de l'historique (Marie), réponses enregistrées et jours clôturés (Jean), absence
totale de réponse (Fatima), semaine suivante entièrement disponible (Paul), créneaux
variés (Karim) et bénévole désactivé dont le lien est refusé (Ancien Bénévole). Certains
jours illustrent l'intervention sur l'autre site.

L'**accès rapide de démonstration** de la page de connexion propose directement Marie
Dupont et Paul Durand, qui ont un historique et affichent donc des propositions de
remplissage pour une semaine encore sans réponse, ainsi que Fatima Benali, qui illustre
l'absence totale de réponse. Les autres profils restent accessibles par les liens
affichés par le script.

**Jean-Pierre De La Roche** (prénom composé) illustre le cas de deux demi-journées
distinctes : le mardi, il vient le matin à Vairé puis l'après-midi aux Essarts ; le
mercredi, il n'est disponible que le matin aux Essarts. C'est le profil à ouvrir pour
tester le second cadran de la page bénévole.

Le script affiche un récapitulatif des disponibilités par jour et par site. Il refuse de
s'exécuter si `APP_ENV=production`. Les lignes existantes (créneaux, demi-journées) sont
créées dans le format actuel de la base, avec deux demi-journées par jour plein.

#### Comptes administrateurs de démonstration

Deux comptes couvrent les deux rôles :

| Rôle | Adresse | Mot de passe |
| --- | --- | --- |
| **Administrateur principal** | `principal.test@demo.emmaus.fr` | `test-principal-123` |
| **Administrateur** | `admin.test@demo.emmaus.fr` | `test-admin-123` |

Ces comptes ont volontairement des mots de passe simples et restent réservés au
développement local et au staging. **Ils ne doivent jamais être utilisés en production.**
Le compte administrateur principal réel reste celui défini par `ADMIN_EMAIL` et
`ADMIN_PASSWORD`. Relancer `seed_demo` réinitialise leur mot de passe.

#### Connexion rapide (hors production)

Sur les environnements de test (`APP_ENV` valant `local`, `test` ou `staging`), la page
`/admin/connexion` affiche des boutons qui connectent en un clic :

- un bouton par compte administrateur de démonstration (les champs sont remplis et le
  formulaire est envoyé) ;
- trois liens directs vers des espaces bénévoles de démonstration.

Ces boutons sont commandés par le serveur, via `GET /api/demo/accounts`. **En production,
cette route renvoie `enabled: false` et aucune donnée** : les boutons n'existent pas.
Tout nom d'environnement inconnu, vide ou mal orthographié désactive également les
raccourcis. C'est un choix délibéré : en cas de doute, on ferme.

### Test de fumée Docker

Une fois la pile démarrée, le script suivant vérifie l'API, PostgreSQL et MailHog de bout
en bout (connexion administrateur, création d'un bénévole, envoi du lien, réception dans
MailHog) :

```bash
python backend/scripts/smoke_test.py
```

Il lit les identifiants dans `.env` et ne doit être utilisé qu'en local.

## Règles métier implémentées

- Période de service du mardi au samedi ; le bénévole voit la période en cours si elle
  est encore ouverte et les quatre suivantes.
- Un jour reste modifiable jusqu'à 23 h 59 la veille, dans le fuseau `Europe/Paris`.
  Une journée non renseignée dans une période **soumise** vaut « indisponible » ; une
  période **non soumise** est affichée « sans réponse » à l'administration.
- Deux sites, Vairé et Les Essarts. Chaque bénévole a un site d’affectation par défaut
  et peut choisir un site différent pour chaque demi-journée.
- Les choix **Matin** et **Après-midi** préremplissent les horaires du site. Le bénévole
  peut choisir une heure à la demi-heure ou les bornes exactes de la demi-journée.
  **Toute la journée** réserve les deux demi-journées, séparées par la pause.
- Les horaires par défaut sont **08:00–12:15 et 14:00–18:00**, du mardi au samedi
  sur les deux sites. L’administrateur principal règle les quatre bornes au quart d’heure,
  par site et par jour. Les horaires des déclarations enregistrées sont conservés.
- Propositions : créneau le plus fréquent parmi les quatre dernières périodes **achevées**
  renseignées, jamais les périodes futures ; jours vides ignorés ; « toute la journée »
  distincte ; créneaux proches si début et fin diffèrent d'au plus 30 minutes ; égalités
  départagées par la réponse la plus récente. Sans historique, aucun préremplissage.
- Lien créé automatiquement, stable lors d'un renvoi, révocable puis régénérable (l'ancien
  lien devient invalide).
- Désactivation : historique conservé, accès au lien refusé. Suppression définitive :
  bénévole, lien et réponses supprimés en cascade.
- Les enregistrements de période d'un même bénévole sont sérialisés (verrou de ligne
  PostgreSQL) : deux sauvegardes simultanées ne provoquent pas d'erreur, la dernière
  l'emporte.
- Le repas suit la pause de midi affichée dans les deux vues du planning.
  Les bénévoles présents jusqu’à la fin du matin et dès la reprise de l’après-midi
  sur le même site y sont inscrits par défaut. L’administration peut les retirer avec
  confirmation et les réinscrire.

## Sécurité et données

- Aucun secret n'est versionné ; `.env` est ignoré par Git.
- Mots de passe administrateurs hachés avec Argon2 et de 12 caractères minimum (compte
  initial, création de compte et réinitialisation) ; sessions signées (JWT HS256) dans un
  cookie `HttpOnly`, `SameSite=Lax`, invalidées par une réinitialisation de mot de passe.
- Jetons de lien générés avec `secrets.token_urlsafe(32)` (256 bits), stockés sous forme
  d'empreinte SHA-256 et chiffrés (Fernet dont la clé est dérivée de `SECRET_KEY`) pour
  permettre le renvoi.
- Signature de session et chiffrement des liens utilisent **deux clés dérivées distinctes**
  (HKDF, domaines `emmaus.session.v1` et `emmaus.link.v1`) : une clé ne peut pas servir à
  l'autre usage.
  Les jetons sont transmis dans le **fragment** de l'URL puis par en-tête HTTP : ils
  n'apparaissent ni dans les journaux d'accès du serveur ni dans les référents.
- Les routes d'administration vérifient l'authentification côté serveur ; l'accès bénévole
  ne permet de lire et modifier que les données du bénévole associé au jeton.
- Le genre du compte administrateur (`homme` ou `femme`) est stocké sur le compte, requis
  à la création et modifiable dans la page Compte ; il détermine le libellé « Connecté »
  ou « Connectée ».
- Le prénom et le nom des administrateurs sont facultatifs, modifiables dans Compte et
  affichés sous le libellé de connexion dans la barre latérale.
- Deux rôles : **Administrateur** (planning, bénévoles, profil) et **Administrateur
  principal** (ajout de comptes et modification des horaires). Le premier compte est
  automatiquement administrateur principal ; les suivants reçoivent le rôle choisi.
- Le genre des bénévoles est renseigné dans le formulaire d'administration et stocké sur
  la fiche. Les fiches existantes sans genre portent le badge « Genre à renseigner ».
- Le prénom et le nom des bénévoles sont deux colonnes distinctes, obligatoires et limitées
  à 50 caractères chacune (validées par l'API et la base) ; le nom complet « Prénom Nom »
  est calculé pour les plannings, les liens et les courriels. Les listes sont triées par nom
  de famille puis prénom.
- Dans l’espace personnel, chaque jour modifiable affiche en haut à droite le choix du
  site, présélectionné sur le site par défaut du bénévole, même si la journée est encore
  marquée « Indisponible ».
- Le site d'affectation par défaut est stocké sur la fiche bénévole. Le site choisi pour
  chaque disponibilité est conservé séparément ; le planning administrateur et les repas
  sont filtrés par site.
- Les journaux d'accès Uvicorn sont désactivés dans Compose ; les courriels et erreurs ne
  contiennent jamais de mot de passe ni de jeton.

## Workflow Git

`main` est la branche stable et ne reçoit jamais de commit direct. Toute modification,
même documentaire, passe par une branche dédiée puis une pull request :

```bash
git switch main
git pull --ff-only origin main
git switch -c feat/nom-court

# ... modifications, tests et commits ...

git push -u origin feat/nom-court
gh pr create --base main --head feat/nom-court
```

Après validation de la pull request, la fusion se fait en squash et la branche est
supprimée :

```bash
gh pr merge --squash --delete-branch
git switch main
git pull --ff-only origin main
```

Conventions de nommage : `feat/`, `fix/`, `docs/`, `chore/`, `refactor/`, `test/`.
Le dépôt distant est [neodelphis/emmaus](https://github.com/neodelphis/emmaus). Le
modèle de pull request rappelle les vérifications à effectuer.

## Dépannage navigateur (Firefox)

La politique de sécurité du contenu (CSP) est volontairement stricte : l'application ne
charge qu'un script externe et n'utilise ni `eval`, ni script intégré, ni URL `file://`.
Si Firefox affiche un message du type « script intégré bloqué (`sandbox eval`) » ou
« ne peut pas charger de données vers `file:///` », il s'agit d'une **extension du
navigateur** (React DevTools, gestionnaire de mots de passe, traducteur, bloqueur de
publicités, etc.) qui tente d'injecter du code ou d'accéder à un fichier local.

Plusieurs bloqueurs de publicités actifs simultanément sont une cause fréquente. Pour
le vérifier : ouvrir Firefox en **mode de dépannage** (menu Aide → Mode de dépannage),
désactiver les extensions une par une, ou ajouter `http://localhost:8080` à la liste
d'autorisation du bloqueur, puis recharger la page. Un test de l'administration dans un
Firefox sans extension ne produit aucun message de ce type. Il ne faut pas ajouter
`'unsafe-inline'` à la CSP pour faire taire ces avertissements : cela affaiblirait la
sécurité de l'application.

## Structure

```text
backend/
  app/
    domain/          règles métier pures (périodes, créneaux, propositions)
    routers/         API publique bénévole et API administration
    services/        liens, courriels, vues et persistance
    models.py        modèle SQLAlchemy
    security.py      hachage, jetons, sessions
  scripts/           jeu de démonstration et test de fumée Docker
  tests/             tests unitaires et tests d'API sur PostgreSQL
frontend/
  src/               interface React (parcours bénévole et administration)
docker/initdb/       création de la base de test
```

## Déploiement staging

Le staging est déployé sur `emmaus-staging.neodelphis.ovh` via GitHub Actions,
GHCR et Traefik. Le workflow exécute les tests et le lint, construit les images,
puis les déploie sur le serveur par SSH.

La procédure complète (DNS, secrets GitHub, clé SSH, `.env.staging`, courriels
OVH et rollback) est décrite dans
[`docs/deployment_staging.md`](docs/deployment_staging.md).

## Préparation de la production

Le [guide de préparation de production](docs/deployment_production.md) décrit le
Compose, la configuration des secrets, les sept sauvegardes locales et le
déploiement manuel d’une version validée sur le staging.

## Licence

Le code source et sa documentation sont diffusés sous [licence MIT](LICENSE).
Les logos et marques d’Emmaüs restent soumis aux droits de leurs titulaires.
