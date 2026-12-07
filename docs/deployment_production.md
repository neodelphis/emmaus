# Première mise en production d’Emmaüs

L’application sera accessible sur [emmaus.neodelphis.com](https://emmaus.neodelphis.com).
Le VPS est `57.129.183.236`, le compte SSH est `debian` et le port est `49094`.
Dans ce guide, les commandes **sur ton Mac** se lancent depuis un terminal local.
Les commandes **sur le VPS** se lancent après `ssh prod`.

Le premier démarrage crée une base PostgreSQL vide dans le volume Docker
`emmaus-production_postgres_data`. Traefik publie le frontend en HTTPS.
PostgreSQL et l’API restent sur le réseau interne du projet.

## 1. Comprendre où placer les fichiers

Oui, `docker/production/` se trouve sous `/home/debian/emmaus` sur le VPS.
Deux fichiers suffisent pour préparer le premier démarrage. Tu les copies à
l’étape 3 en conservant leur emplacement relatif.

| Fichier dans le dépôt | Rôle sur le VPS | Mise en place |
| --- | --- | --- |
| `.env.production.example` | Modèle des paramètres de production | À copier avant le premier lancement |
| `docker/production/init-env.py` | Génère `.env.production` et ses secrets sur le VPS | À copier avant le premier lancement |
| `docker/production/init-db.sh` | Crée les rôles PostgreSQL au premier démarrage du volume | Transféré par GitHub Actions |
| `docker/production/backup-db.py` | Crée et fait tourner les sept sauvegardes PostgreSQL | Transféré par GitHub Actions |
| `docker/production/deploy.py` | Pilote le déploiement, les contrôles et la mise à jour du tag | Transféré temporairement par GitHub Actions |
| `docker-compose.production.yml` | Décrit la pile Docker, les migrations Alembic et le raccordement à Traefik | Transféré par GitHub Actions |

## 2. Vérifier l’accès au VPS et le DNS

**Sur ton Mac**, vérifie l’alias SSH et le domaine.

```bash
ssh -G prod | awk '$1 == "hostname" || $1 == "user" || $1 == "port"'
dig +short A emmaus.neodelphis.com
dig +short AAAA emmaus.neodelphis.com
```

Tu dois retrouver `57.129.183.236`, `debian` et `49094` dans la configuration SSH.
Le DNS IPv4 doit renvoyer `57.129.183.236`. Une réponse vide pour `AAAA` convient.
Si une adresse IPv6 apparaît, elle doit également mener au Traefik de production.

**Sur le VPS**, vérifie que le compte peut utiliser Docker et écrire dans le
répertoire créé. Le réseau `proxy-net` doit exister. Traefik utilise le point d’entrée
`websecure` et le résolveur `letsencrypt`.

```bash
ssh prod
cd /home/debian/emmaus
pwd
test -w . && echo 'Répertoire accessible en écriture'
python3 --version
docker compose version
docker ps --format '{{.Names}}' | grep -Fx traefik
docker network inspect proxy-net --format '{{.Name}}'
exit
```

## 3. Préparer les paramètres de l’application

**Sur ton Mac**, dans le dépôt où se trouvent les deux fichiers, lance les commandes
suivantes.

```bash
cd ~/Developer/emmaus
ssh -T prod 'mkdir -p /home/debian/emmaus/docker/production'
scp .env.production.example prod:/home/debian/emmaus/
scp docker/production/init-env.py prod:/home/debian/emmaus/docker/production/
```

**Sur le VPS**, crée le fichier de configuration et ouvre-le dans un éditeur.

```bash
ssh prod
cd /home/debian/emmaus
python3 docker/production/init-env.py
nano .env.production
```

Le script crée `.env.production` en mode `600` et conserve le fichier si tu l’avais
déjà créé. Dans ce cas, passe directement à l’édition.

| Paramètres | Valeur pour le premier lancement |
| --- | --- |
| `PRODUCTION_HOST` | `emmaus.neodelphis.com`, sans `https://` |
| `TRAEFIK_NETWORK` et `TRAEFIK_CERT_RESOLVER` | `proxy-net` et `letsencrypt` |
| `IMAGE_TAG` et `APP_VERSION` | Laisse les valeurs vides. GitHub Actions les écrira après le premier déploiement réussi. |
| `POSTGRES_PASSWORD`, `POSTGRES_MIGRATOR_PASSWORD`, `POSTGRES_APP_PASSWORD` et `SECRET_KEY` | Garde les valeurs générées sur le VPS. |
| `SEED_ADMIN` | `true` |
| `ADMIN_EMAIL` et `ADMIN_GENDER` | L’adresse réelle du premier administrateur principal, puis `homme` ou `femme` |
| `ADMIN_PASSWORD` | Garde le mot de passe initial généré et récupère-le dans l’éditeur pour le conserver dans ton coffre. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USE_SSL` | Pour la configuration OVH du modèle, `ssl0.ovh.net`, `465` et `true`. |
| `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` | Le compte SMTP réel et son expéditeur autorisé. Par exemple, `SMTP_FROM='Emmaus <expediteur@exemple.fr>'`. |

Compose interprète les caractères spéciaux des valeurs non entre guillemets.
Pour un mot de passe SMTP contenant un `$` ou un `#`, encadre la valeur de
guillemets simples.

Dans Nano, enregistre avec **Ctrl+O**, puis **Entrée**, puis quitte avec **Ctrl+X**.
Vérifie les permissions et reviens au terminal de ton Mac.

```bash
chmod 600 .env.production
ls -l .env.production
exit
```

Conserve `SECRET_KEY` dans ton coffre de mots de passe. Elle est nécessaire pour
retrouver et renvoyer les liens personnels à partir d’une base restaurée. Les mots
de passe PostgreSQL sont également nécessaires pour recréer les rôles à l’identique.
Après initialisation, les mots de passe stockés dans PostgreSQL doivent être
changés dans PostgreSQL lui-même.

## 4. Autoriser GitHub Actions à se connecter au VPS

### Vérifier les variables GitHub

**Sur ton Mac**, dans le dépôt, vérifie que `gh` est connecté et que les cinq variables
de l’environnement `production` existent.

```bash
gh auth status
gh variable list --env production
```

| Variable de l’environnement GitHub | Valeur |
| --- | --- |
| `PRODUCTION_HOST` | `57.129.183.236` |
| `PRODUCTION_USER` | `debian` |
| `PRODUCTION_PORT` | `49094` |
| `PRODUCTION_DEPLOY_PATH` | `/home/debian/emmaus` |
| `PRODUCTION_URL` | `https://emmaus.neodelphis.com` |

### Installer une clé SSH dédiée

**Sur ton Mac**, crée une paire dédiée au workflow. Si elle existe déjà à cet
emplacement, réutilise-la et passe à la commande suivante.

```bash
ssh-keygen -t ed25519 -f "$HOME/.ssh/emmaus-prod-actions" -C emmaus-production -N ''
```

La clé privée restera dans ce fichier local et dans les secrets GitHub. La commande
suivante ajoute uniquement la clé publique au compte `debian` du VPS et peut être
relancée si nécessaire.

```bash
ssh -T prod '
  umask 077
  mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh" || exit 1
  auth="$HOME/.ssh/authorized_keys"
  touch "$auth" && chmod 600 "$auth" || exit 1
  IFS= read -r key && test -n "$key" || exit 1
  grep -Fqx -- "$key" "$auth" || printf "%s\n" "$key" >> "$auth"
' < "$HOME/.ssh/emmaus-prod-actions.pub"
```

### Enregistrer la clé publique du VPS

**Sur ton Mac**, récupère la clé publique d’hôte via ta connexion `ssh prod`
habituelle. La ligne enregistrée identifie le serveur par son IP et son port.

```bash
host_key=$(ssh -T prod 'cat /etc/ssh/ssh_host_ed25519_key.pub') &&
  printf '%s\n' "$host_key" |
  awk '{print "[57.129.183.236]:49094", $1, $2}' > "$HOME/.ssh/emmaus-prod-known-hosts"
```

Vérifie ensuite que la clé dédiée fonctionne directement par l’IP et le port, comme
dans GitHub Actions. La commande doit afficher `debian` et s’achever sans demander
de mot de passe.

```bash
ssh -F /dev/null -T -p 49094 \
  -i "$HOME/.ssh/emmaus-prod-actions" \
  -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
  -o "UserKnownHostsFile=$HOME/.ssh/emmaus-prod-known-hosts" \
  debian@57.129.183.236 \
  'whoami && test -w /home/debian/emmaus && test -r /home/debian/emmaus/.env.production'
```

Si `ssh prod` fonctionne seul, vérifie les paramètres supplémentaires de l’alias
et l’accès au port `49094` depuis un runner GitHub. En cas d’erreur de clé d’hôte,
compare la clé du serveur et celle enregistrée avant de la remplacer.

### Enregistrer les deux secrets

**Sur ton Mac**, envoie les deux fichiers directement dans l’environnement GitHub
`production`.

```bash
gh secret set PRODUCTION_SSH_KEY --env production < "$HOME/.ssh/emmaus-prod-actions"
gh secret set PRODUCTION_KNOWN_HOSTS --env production < "$HOME/.ssh/emmaus-prod-known-hosts"
gh secret list --env production
```

Le jeton temporaire du workflow sert à télécharger les images GHCR. Si le
téléchargement renvoie une erreur d’autorisation, vérifie que les paquets
`neodelphis/emmaus/backend` et `neodelphis/emmaus/frontend` autorisent la lecture
depuis le dépôt `neodelphis/emmaus`.

## 5. Choisir la version et lancer le premier déploiement

Pour le premier lancement, choisis le commit de la version de lancement dans
`main`. Attends que son déploiement staging ait réussi. Le workflow de production
vérifie le commit exact avant toute connexion au VPS.

**Sur ton Mac**, affiche les derniers déploiements staging réussis déclenchés par
une mise à jour de `main`. Repère le commit voulu et relève le tag `sha-…` de sa ligne.

```bash
gh run list --workflow deploy-staging.yml --branch main --event push --status success \
  --limit 5 --json displayTitle,headSha,url \
  --jq '.[] | ["sha-" + .headSha, .displayTitle, .url] | @tsv'
```

Lance le déploiement en collant le tag complet lorsque le terminal le demande.

```bash
printf 'Tag à déployer (sha- suivi du commit complet) : '
read -r production_tag
gh workflow run deploy-production.yml --ref main -f "image_tag=$production_tag"
```

Tu peux aussi passer par **Actions → Déploiement production → Run workflow**,
sélectionner `main` et saisir ce même tag. Ouvre ensuite l’exécution dans GitHub ou
laisse cette commande te proposer de la suivre.

```bash
gh run watch --exit-status
```

Choisis l’exécution **Déploiement production** proposée. Le workflow télécharge les
deux images, crée la base au premier passage, exécute Alembic, démarre l’application et
vérifie HTTPS. Il sauvegarde la base à chaque déploiement suivant et met à jour
`IMAGE_TAG` et `APP_VERSION` dans `.env.production` après les contrôles HTTPS.
La page **À propos** interroge le serveur pour afficher le tag de version
`vX.Y.Z` associé au commit déployé, ou l’identifiant du commit s’il n’a pas de tag.

## 6. Vérifier le site et le premier compte

**Sur ton Mac**, vérifie que l’API répond `{"status":"ok"}` puis ouvre la page de
connexion.

```bash
curl -fsS https://emmaus.neodelphis.com/api/health
open https://emmaus.neodelphis.com/admin/connexion
```

1. Connecte-toi avec `ADMIN_EMAIL` et le mot de passe initial. Dans **Compte**,
   vérifie que le rôle affiché est **Administrateur principal**.
2. Choisis **Changer mon mot de passe** dans **Compte**. Vérifie que le courriel
   arrive, définis le nouveau mot de passe et reconnecte-toi avec celui-ci.
3. Vérifie le planning et les horaires des deux sites. Teste l’envoi d’un lien
   bénévole vers une adresse que tu contrôles avant l’envoi général.
4. Dans **À propos**, vérifie que la version correspond à celle que tu as déployée.

**Sur le VPS**, après avoir validé le premier compte, ouvre `.env.production`.

```bash
ssh prod
cd /home/debian/emmaus
nano .env.production
```

Remplace les valeurs d’initialisation par les quatre lignes suivantes. Conserve
les autres paramètres, notamment le tag renseigné par le workflow.

```dotenv
SEED_ADMIN=false
ADMIN_EMAIL=
ADMIN_GENDER=
ADMIN_PASSWORD=
```

Applique le changement à l’API, puis redémarre le frontend pour qu’il reprenne
l’adresse du conteneur API.

```bash
docker compose --env-file .env.production -f docker-compose.production.yml \
  up -d --wait --no-deps api
docker compose --env-file .env.production -f docker-compose.production.yml restart web
curl -fsS https://emmaus.neodelphis.com/api/health
```

## 7. Mettre en place les sept sauvegardes quotidiennes

**Sur le VPS**, dans `/home/debian/emmaus`, lance la première sauvegarde et vérifie
que le fichier `.dump` apparaît.

```bash
python3 docker/production/backup-db.py
ls -lh backups/
crontab -e
```

Ajoute la ligne suivante **au crontab de `debian`**, en conservant les tâches
existantes. Elle lance la sauvegarde à 3 h selon l’heure du serveur.

```cron
0 3 * * * /usr/bin/python3 /home/debian/emmaus/docker/production/backup-db.py
```

Vérifie l’enregistrement avec `crontab -l`. Le dossier privé `backups/` contient au
plus sept fichiers, numérotés selon le jour de la semaine à Paris. Chaque jour
remplace le même jour de la semaine précédente après une sauvegarde réussie.

Pour vérifier qu’un dump se restaure, utilise une pile PostgreSQL isolée où les
trois rôles ont été recréés. Adapte le chemin du dump et configure tes commandes
`docker compose` pour cette pile de test avant de les lancer.

```bash
docker compose exec -T db createdb -U emmaus_owner -T template0 emmaus_restore
docker compose exec -T db pg_restore -U emmaus_owner --exit-on-error \
  -d emmaus_restore < backups/emmaus-1.dump
docker compose exec -T db psql -U emmaus_owner -d emmaus_restore \
  -c 'SELECT version_num FROM alembic_version;'
```

Vérifie aussi les comptes, les horaires et les réponses dans la base de
restauration. Les sept fichiers sont stockés sur le VPS et dépendent de son
disque.

## Si le déploiement échoue

Commence par le journal de l’étape en erreur dans GitHub Actions. Si le workflow
est arrivé au démarrage des conteneurs, utilise le tag de la tentative pour examiner
la pile sur le VPS, même si `.env.production` contient encore le tag précédent ou
un tag vide.

```bash
ssh prod
cd /home/debian/emmaus
printf 'Tag de la tentative : '
read -r IMAGE_TAG
export IMAGE_TAG
docker compose --env-file .env.production -f docker-compose.production.yml ps -a
docker compose --env-file .env.production -f docker-compose.production.yml logs migrate
unset IMAGE_TAG
```

Vérifie l’issue de la migration avant de relancer. Le tag enregistré ne suffit
pas pour revenir sur une migration déjà appliquée à la base.
