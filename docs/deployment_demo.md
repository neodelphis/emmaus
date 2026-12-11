# Démonstration publique Emmaüs

La [démo](https://emmaus.demo.neodelphis.ovh/) tourne sur le VPS de staging. Elle utilise
le projet Compose `emmaus-demo`, son propre volume PostgreSQL et ses propres secrets.
Seul Nginx rejoint le réseau Traefik `proxy-net`. Les visiteurs partagent 22 fiches
fictives et deux comptes publics. Les plafonds serveur sont de 50 fiches, y compris les
inactives, et 8 administrateurs. Les trois fiches accessibles en raccourci restent
disponibles pour les visiteurs. Les courriels sont simulés par l’API sans connexion SMTP.

## Installation initiale

1. Créer l’enregistrement DNS `emmaus.demo.neodelphis.ovh` vers l’IPv4 du VPS.
   Traefik obtient le certificat via le resolver `letsencrypt`.
2. Créer la configuration secrète sur le VPS. Le poste local utilise l’alias SSH `staging`.

   ```sh
   ssh staging 'umask 077; mkdir -p ~/emmaus-demo; cd ~/emmaus-demo; if [ ! -e .env.demo ]; then
     printf "POSTGRES_PASSWORD=%s\nSECRET_KEY=%s\n" "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env.demo
   fi'
   ```

3. Lancer le déploiement. La CI construit les images et déploie seulement la démo si
   `demo=true`. Le premier déploiement applique les migrations et charge le jeu fictif.

   ```sh
   gh workflow run deploy-staging.yml --ref main -f demo=true
   ```

4. Installer le minuteur sur le VPS après le premier déploiement.

   ```sh
   ssh staging 'cd ~/emmaus-demo &&
     sudo install -m 0644 docker/demo/emmaus-demo-reset.service docker/demo/emmaus-demo-reset.timer /etc/systemd/system/ &&
     sudo systemctl daemon-reload &&
     sudo systemctl enable --now emmaus-demo-reset.timer &&
     systemctl list-timers emmaus-demo-reset.timer'
   ```

## Mise à jour et remise à zéro

Relancer la commande GitHub Actions ci-dessus pour construire la version courante,
ou ajouter `-f image_tag=sha-<commit>` pour déployer des images GHCR déjà publiées.
Le staging conserve son propre déploiement.

Le minuteur du VPS démarre la remise à zéro à 4 h, heure de Paris, tous les jours.
L’opération republie les données fictives dans une transaction PostgreSQL et renouvèle
les liens et sessions publics. Elle est réservée à `APP_ENV=demo` avec la base
`emmaus_demo`. Pour la lancer à la demande ou examiner le résultat :

```sh
ssh staging 'sudo systemctl start emmaus-demo-reset.service'
ssh staging 'sudo journalctl -u emmaus-demo-reset.service -n 20 --no-pager'
```

Après mise en ligne, vérifier la connexion des deux rôles et les trois accès bénévoles
depuis la page d’entrée. Vérifier également l’en-tête `X-Robots-Tag: noindex` sur HTTPS.
