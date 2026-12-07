# Préparer la production Emmaüs

Hôte prévu `emmaus.neodelphis.com`, sur le VPS de production `57.129.183.236`.
Le projet Compose `emmaus-production` crée son volume `emmaus-production_postgres_data`
au premier démarrage. Il démarre avec une base PostgreSQL neuve. Seul le frontend
rejoint le réseau externe de Traefik. La base et l’API restent sur le réseau du projet.

## Préparer le VPS et les secrets

1. Prévoir un enregistrement DNS **A** pour `emmaus.neodelphis.com`, pointant vers
   `57.129.183.236`. Vérifier Traefik, le réseau Docker `proxy-net` (ou son nom réel),
   les points d’entrée HTTPS et le résolveur Let’s Encrypt. Vérifier tout enregistrement
   AAAA existant avant la bascule.
2. Placer `.env.production.example` et `docker/production/init-env.py` dans
   `/home/debian/emmaus`, en conservant leurs chemins depuis la racine du dépôt.
   Le workflow transférera le Compose et les autres scripts au premier déploiement.
3. Générer les secrets sur le serveur.

```bash
cd /home/debian/emmaus
python3 docker/production/init-env.py
```

Le script crée `.env.production` en mode `600` et refuse de le remplacer. Il génère
trois mots de passe PostgreSQL distincts, la clé de l’application et le mot de passe
initial de l’administrateur. Compléter le fichier dans un éditeur sur le VPS.

- Laisser `IMAGE_TAG` vide au premier démarrage. Le workflow le renseigne après
  les vérifications, puis le remplace à chaque déploiement réussi.
- `ADMIN_EMAIL` et `ADMIN_GENDER` identifient le premier administrateur principal.
  Garder `SEED_ADMIN=true` pour ce premier démarrage.
- `SMTP_USERNAME`, `SMTP_PASSWORD` et `SMTP_FROM` identifient le compte et l’expéditeur
  autorisé. Le modèle prévoit OVH en TLS sur le port 465. Protéger les caractères
  spéciaux selon la syntaxe Compose, par exemple `SMTP_FROM='Emmaus <expediteur@exemple.fr>'`.
- `TRAEFIK_NETWORK` et `TRAEFIK_CERT_RESOLVER` doivent correspondre à la configuration
  du VPS de production.

Conserver `SECRET_KEY` dans le coffre de mots de passe. Elle est nécessaire pour
retrouver et renvoyer les liens personnels à partir d’une base restaurée. Les mots
de passe PostgreSQL du modèle sont hexadécimaux pour être utilisables dans les URL.
Changer le fichier d’environnement après initialisation ne change pas les mots de
passe stockés dans PostgreSQL.

## Configurer GitHub Actions

Dans le dépôt GitHub, ouvrir **Settings → Environments → production**. Créer
l’environnement s’il manque et vérifier les variables suivantes.

| Variable | Valeur |
| --- | --- |
| `PRODUCTION_HOST` | `57.129.183.236` |
| `PRODUCTION_USER` | `debian` |
| `PRODUCTION_DEPLOY_PATH` | `/home/debian/emmaus` |
| `PRODUCTION_URL` | `https://emmaus.neodelphis.com` |
| `PRODUCTION_PORT` | Port SSH du VPS. Valeur par défaut `22`. |

Ajouter deux secrets à cet environnement.

- `PRODUCTION_SSH_KEY` contient la clé privée SSH dédiée à GitHub Actions.
  Générer la paire sur son poste avec
  `ssh-keygen -t ed25519 -f ~/.ssh/emmaus-prod-actions -C emmaus-production -N ''`.
  Ajouter la clé publique à `~debian/.ssh/authorized_keys` sur le VPS. Le compte
  SSH doit pouvoir écrire dans `/home/debian/emmaus` et utiliser Docker.
- `PRODUCTION_KNOWN_HOSTS` contient la clé publique **du serveur** dans le format
  SSH `known_hosts`. Sur le VPS, pour le port SSH 22, obtenir la ligne avec
  `awk '{print "57.129.183.236", $1, $2}' /etc/ssh/ssh_host_ed25519_key.pub`.
  Si le port SSH diffère, remplacer le premier champ par `[57.129.183.236]:PORT`.

Le jeton temporaire fourni par GitHub au workflow sert à récupérer les deux images
GHCR. Si leur accès est restreint, vérifier que les deux paquets autorisent la
lecture depuis le dépôt `neodelphis/emmaus`.

## Déployer une version

Une fois le workflow fusionné dans `main`, ouvrir **Actions → Déploiement production
→ Run workflow**, sélectionner la branche `main` et renseigner le tag
`sha-<commit complet>` des images. Le workflow exige qu’un déploiement automatique
sur le staging ait réussi pour ce commit précis. Une fusion dans `main` continue
de déclencher le staging uniquement.

Le workflow transfère la configuration de la version choisie et télécharge ses
images. Il sauvegarde la base si elle existe, exécute les migrations et contrôle
`https://emmaus.neodelphis.com/api/health`. Après confirmation, il inscrit la version
dans `.env.production`.

Si une étape échoue, GitHub signale l’erreur et le fichier conserve son tag
précédent. Vérifier l’état des conteneurs et la migration avant de relancer.
Un changement de schéma déjà appliqué demande sa propre procédure de reprise.
Depuis `/home/debian/emmaus`, utiliser le tag de la tentative pour examiner la pile.

```bash
export IMAGE_TAG='sha-<commit>'
docker compose --env-file .env.production -f docker-compose.production.yml ps -a
docker compose --env-file .env.production -f docker-compose.production.yml logs migrate
unset IMAGE_TAG
```

## Finaliser le premier démarrage

Le conteneur PostgreSQL initialise les rôles. Le service `migrate` crée le schéma
et les horaires initiaux, puis l’API démarre avec un rôle sans droit de modifier
le schéma. Le premier compte est créé à ce premier démarrage. Se connecter,
vérifier le compte principal et changer le mot de passe initial. Dans
`.env.production`, passer à `SEED_ADMIN=false`, vider `ADMIN_EMAIL`, `ADMIN_GENDER`
et `ADMIN_PASSWORD`, puis recréer l’API et redémarrer le frontend pour
qu’il reprenne l’adresse du nouveau conteneur.

```bash
docker compose --env-file .env.production -f docker-compose.production.yml up -d --wait --no-deps api
docker compose --env-file .env.production -f docker-compose.production.yml restart web
```

Tester la réception d’un lien bénévole et d’un courriel de réinitialisation avec
les paramètres réels avant l’envoi général. Le jeu de démonstration est réservé
aux environnements de test.

## Sauvegarde quotidienne sur le VPS

Depuis le répertoire du projet, lancer une première sauvegarde.

```bash
python3 docker/production/backup-db.py
```

Programmer ensuite la commande une fois par jour dans le crontab du compte qui
gère la pile. Adapter le chemin absolu et l’heure au VPS.

```cron
0 3 * * * /usr/bin/python3 /home/debian/emmaus/docker/production/backup-db.py
```

Le dossier privé `backups/` contient au plus sept dumps, numérotés selon le jour
de la semaine à Paris. Le lundi suivant remplace le lundi précédent, sans
supprimer la sauvegarde précédente si le nouveau dump échoue.

Tester un dump dans une **base de restauration dédiée**, dans une pile PostgreSQL
isolée dont les trois rôles ont été recréés. Dans les commandes suivantes,
`docker compose` doit viser cette pile de test.

```bash
docker compose exec -T db createdb -U emmaus_owner -T template0 emmaus_restore
docker compose exec -T db pg_restore -U emmaus_owner --exit-on-error \
  -d emmaus_restore < backups/emmaus-1.dump
docker compose exec -T db psql -U emmaus_owner -d emmaus_restore \
  -c 'SELECT version_num FROM alembic_version;'
```

Choisir un fichier existant et vérifier les comptes, les horaires et les réponses.
Les archives restent sur ce VPS et couvrent une erreur de manipulation ou une
mise à jour ratée. Une perte du VPS ou de son stockage emporterait également ces
archives.
