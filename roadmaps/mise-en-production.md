# Feuille de route — première mise en production

Ce document rassemble ce qui doit être fait **avant** de lancer la V1 en production réelle,
avec de vraies données de bénévoles. Il ne décrit pas le fonctionnement quotidien : les
règles métier et les décisions d'implémentation restent dans
[version-de-travail.md](version-de-travail.md), et les constats de revue dans
[revue-claude.md](revue-claude.md).

Le staging (voir [DEPLOYMENT_STAGING.md](../docs/DEPLOYMENT_STAGING.md)) sert de répétition
générale : chaque point ci-dessous doit être validé sur le staging avant la production.

## Principe directeur

En développement, la base est jetable : `seed_demo.py` la recrée à volonté. En production,
les réponses des bénévoles et les liens personnels sont **irremplaçables** — un bénévole
n'a pas de compte, son lien est son seul accès. Toutes les décisions ci-dessous découlent
de cette différence.

## 1. Migrations de schéma (Alembic)

- [x] Révision initiale `0001` du schéma PostgreSQL, y compris les horaires initiaux.
- [x] Les piles Docker exécutent les migrations avant l’API. L’API vérifie la révision
      et refuse de démarrer sur un schéma incompatible.
- [x] Les tests backend partent d’une base créée par Alembic et vérifient son modèle.
- [ ] Valider le premier déploiement Alembic sur le VPS de staging. Les données y sont
      fictives. Un nouveau volume est prévu et l’ancien reste disponible.

La factory d’application reste en place. Les migrations importent les modèles sans
charger l’application FastAPI.

## 2. Données de production

- [ ] **Retirer la création automatique des identifiants de démonstration** : le compte
      initial et les bénévoles de `seed_demo.py` ne doivent pas exister en production.
      Prévoir un compte administrateur principal aux identifiants réels, changés après la
      première connexion.
- [ ] **Vérifier qu'aucune donnée de démonstration** ne subsiste (`seed_demo.py` est
      réservé au développement et au staging).
- [ ] Partir d'une base **vide**, jamais d'un volume de staging copié.

## 3. Secrets et configuration

- [ ] Générer une `SECRET_KEY` **propre à la production** (`openssl rand -hex 32`), distincte
      du staging.
- [ ] **Conséquence à anticiper** (point 29 de `version-de-travail.md`) : changer
      `SECRET_KEY` invalide les sessions et rend illisibles les liens déjà chiffrés. En
      production, régénérer les liens demanderait de les renvoyer aux bénévoles — la clé doit
      donc être générée **une seule fois**, fixée avant la mise en service, et sauvegardée
      dans le coffre de mots de passe.
- [ ] Configurer le SMTP réel (OVH) avec `SMTP_USE_SSL=true` ou STARTTLS, et vérifier un
      envoi de bout en bout.
- [ ] Vérifier que `.env.production` n'est **jamais** versionné et que ses droits sont
      restreints.

## 4. Sécurité et exploitation

La pile de production et le générateur de secrets sont décrits dans le
[guide de préparation](../docs/DEPLOYMENT_PRODUCTION.md). Le domaine prévu est
`emmaus.neodelphis.com`, sur le VPS dédié `57.129.183.236`.

- [ ] `COOKIE_SECURE=true` (HTTPS obligatoire).
- [ ] Vérifier le HSTS et la redirection HTTPS côté Traefik.
- [ ] Décider du sort de `/api/docs` (le fermer en production).
- [x] Préparer une **sauvegarde PostgreSQL quotidienne** sur le VPS, avec sept
      fichiers maximum. La rotation et la restauration ont été validées sur une pile isolée.
- [ ] Programmer la sauvegarde et vérifier son premier passage sur le VPS.
- [ ] Vérifier l'absence de connexion réseau sortante non nécessaire sur le VPS.
- [ ] Vérifier la rotation des journaux et l'absence de données personnelles dans ceux-ci.

## 5. Récolement avant mise en service

- [ ] `pytest`, `ruff`, `npm run lint`, `npm run build` verts sur `main`.
- [ ] `python backend/scripts/smoke_test.py` vert sur une pile reconstruite depuis un volume
      vierge.
- [ ] Parcours complet vérifié sur mobile : connexion, création d'un bénévole, envoi du
      lien, déclaration d'une période, lecture du planning.
- [ ] Repas de midi et propositions vérifiés avec des données réelles.

## Décisions encore ouvertes

Ces questions sont listées dans `version-de-travail.md` (section « Points d'attention
restants ») et doivent être tranchées avant la production :

- Périodes visibles le samedi, historique des propositions, coupure matin/après-midi,
  horaire du repas, identité visuelle.
- Un administrateur ne peut être ni désactivé ni supprimé, et l'API ne permet pas de changer
  son mot de passe hors réinitialisation : confirmer que c'est voulu pour la V1.
