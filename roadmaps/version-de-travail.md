# Feuille de route de travail — V1 locale

Ce document est le suivi opérationnel de la
[feuille de route initiale](feuille-de-route-initiale.md). Il consigne les décisions
d'implémentation, l'avancement et les points en attente. Les règles métier de la feuille
initiale et de [AGENTS.md](../AGENTS.md) restent la référence.

## État d'avancement

| Phase | État | Validation |
| --- | --- | --- |
| 0. Socle local et documentation | Terminé | Docker Compose, README, `.env.example` |
| 1. Modèle, sécurité et authentification | Terminé | Tests API et unitaires |
| 2. API bénévole et règles métier | Terminé | Tests périodes, créneaux, propositions |
| 3. API d'administration | Terminé | Tests liens, semaines, horaires, comptes |
| 4. Interface bénévole | Terminé | Vérification Chromium mobile et bureau |
| 5. Interface d'administration | Terminé | Vérification Chromium mobile et bureau |
| 6. Validation et finition | Terminé | Pile Docker reconstruite depuis un volume vierge |
| 7. Déploiement distant (hors V1) | Non commencé | Voir [mise-en-production.md](mise-en-production.md) |

Les travaux restants sont suivis dans [travaux-restants.md](travaux-restants.md).

La spécification « deux créneaux par jour » a été fusionnée dans les décisions
d'implémentation ci-dessous (points 30 à 34), backend et interface livrés.

## Décisions d'implémentation

1. **Semaine de service et périodes visibles.** La période « courante » est le mardi de la
   semaine contenant la date, la semaine de service allant du mardi au samedi. Les
   périodes proposées sont la période courante si au moins un jour est encore modifiable,
   puis les quatre suivantes. Une période est ouverte tant qu'au moins un de ses jours est
   strictement postérieur à la date du jour à Paris. Conséquence assumée : le samedi, la
   période en cours est entièrement close et seules les quatre suivantes sont proposées.
2. **Clôture d'un jour.** Un jour est modifiable si sa date est strictement postérieure à
   la date courante à Paris (fermeture à 23 h 59 la veille). Le jour même n'est plus
   modifiable.
3. **Soumission et jours vides.** Une `AvailabilityResponse` conserve les dates
   renseignées pour une période. Une date renseignée sans ligne `DayAvailability`
   vaut « indisponible ». Les autres dates restent « sans réponse » et ne contribuent
   pas au compteur d'indisponibles du planning. Les réponses enregistrées avant
   l'introduction de cette distinction couvrent encore la période entière.
   L'enregistrement applique les choix aux seuls jours ouverts validés ou modifiés.
4. **Historique des propositions.** Seules les périodes dont le samedi est strictement
   antérieur à aujourd'hui sont utilisées, et seulement les quatre plus récentes ayant une
   réponse soumise (même si des jours y sont vides). Les déclarations futures et la
   période en cours sont exclues.
5. **Regroupement des créneaux proches.** La relation « proche » (début et fin à
   ≤ 30 minutes) n'étant pas transitive, les créneaux sont regroupés autour de la réponse
   la plus récente encore libre. Le groupe le plus nombreux gagne, puis la réponse réelle
   la plus récente du groupe est reprise. Égalité entre catégories : réponse la plus
   récente.
6. **Liens personnels.** Le jeton aléatoire est stocké sous forme d'empreinte et chiffré
   pour permettre le renvoi sans régénération. Le lien est envoyé sous la forme
   `FRONTEND_URL/b#<jeton>` ; l'interface lit le fragment et appelle l'API avec l'en-tête
   `X-Volunteer-Token`. Ainsi le jeton n'apparaît pas dans les journaux d'accès. La
   révocation supprime le jeton ; la régénération en crée un nouveau.
7. **Sessions administrateur.** JWT signé dans un cookie `HttpOnly`/`SameSite=Lax`. Un
   compteur `session_version` est incrémenté à chaque réinitialisation de mot de passe,
   ce qui invalide immédiatement les sessions antérieures.
8. **Horaires d'ouverture.** Table par jour de semaine (mardi = 1 … samedi = 5). Une
   modification ne touche pas aux réponses ; les nouvelles saisies sont validées contre
   les horaires courants.
9. **Migrations.** La V1 locale crée le schéma avec `Base.metadata.create_all` au
   démarrage. Aucune migration Alembic n'est introduite à ce stade ; il faudra en ajouter
   une avant tout déploiement avec données persistantes.
10. **Base de test.** Les tests d'API utilisent PostgreSQL uniquement, via
    `TEST_DATABASE_URL` et la base `emmaus_test` créée par le script d'initialisation
    Docker. Aucun repli SQLite. Comme la suite supprime et recrée les tables, `pytest`
    refuse de démarrer si le nom de la base de `TEST_DATABASE_URL` ne se termine pas par
    `_test`.
11. **Port hôte PostgreSQL.** Le port `5433` est exposé côté hôte pour cohabiter avec un
    PostgreSQL local ; l'API utilise `db:5432` dans Compose. Toute modification de port
    devra mettre à jour ce document, le README et les configurations.
12. **Image de build frontend.** Le build utilise `node:24-bookworm-slim` et non Alpine :
    le binaire natif de Rollup employé par Vite échoue sur musl avec la version actuelle.
13. **Repas de midi.** Les bénévoles disponibles **toute la journée** sont inscrits par
    défaut au repas de 12:30–13:30. Une table `meal_exclusions` conserve uniquement les
    retraits ; l'absence de ligne vaut inscription. L'administration peut retirer un
    bénévole avec une confirmation et le réinscrire. Les bénévoles ayant seulement un
    créneau horaire ne sont pas concernés par ce repas. Le retrait ne survit qu'à un
    réenregistrement « toute la journée » **sur le même site** : tout autre changement de
    la journée (créneau, indisponible, autre site) supprime l'exclusion et réinscrit le
    bénévole par défaut s'il redevient disponible toute la journée.
14. **Genre des administrateurs.** Un champ `gender` (`homme` ou `femme`, nullable pour
    les comptes historiques) est stocké sur `admin_users`. Il est requis à la création
    d’un compte et modifiable dans la page Compte via `PATCH /api/admin/auth/me`. Le
    libellé de la barre latérale suit ce genre. Le compte initial reçoit `ADMIN_GENDER`
    au démarrage s’il n’a pas encore de genre. La colonne est ajoutée aux bases
    existantes par un `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` idempotent, dans
    l’attente d’une migration Alembic.
15. **Genre des bénévoles.** Un champ `gender` (`homme` ou `femme`, nullable pour les
    fiches historiques) est stocké sur `volunteers`. Il est requis dans le formulaire
    d'administration et permet de préparer des accords adaptés dans les messages. Les
    fiches sans genre affichent « Genre à renseigner ». La colonne est ajoutée aux bases
    existantes par un `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` idempotent.
16. **Multi-sites.** L’association dispose de deux sites fixes, **Vairé** (`vaire`) et
    **Les Essarts** (`les-essarts`). Chaque bénévole a un `default_site` ; chaque
    disponibilité quotidienne porte un `site` et une seule valeur est possible par jour.
    L’administration choisit le site du planning et retrouve par défaut son dernier site
    (`admin_users.last_site`, mis à jour via `PUT /api/admin/auth/last-site`). Les
    horaires sont stockés dans `site_opening_hours`, avec copie des anciennes valeurs
    dans Vairé. Le planning d’un site traite les disponibilités de l’autre site comme
    indisponibles ; les repas sont eux aussi filtrés par site. Les colonnes de site sont
    ajoutées aux bases existantes par des `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` et
    les données historiques sont affectées à Vairé.
17. **Interface bénévole simplifiée.** L’espace personnel ne montre plus les jours
    clôturés et le bandeau d’information global a été retiré. Les choix tiennent sur une
    ligne en trois colonnes : **Toute la journée** à gauche, **Matin** et **Après-midi**
    empilés au centre, **Indisponible** à droite. Les horaires des demi-journées
    apparaissent et restent ajustables après sélection.
    Les valeurs initiales sont 08:00–12:00 et 14:00–18:00, adaptées aux horaires du site ;
    les données restent un créneau continu unique. La sélection des périodes affiche
    deux semaines à la fois. Les chevrons sélectionnent la semaine précédente ou suivante
    et ajustent les deux semaines affichées. Le titre et le sélecteur présentent les dates
    de la semaine civile, selon les
    [règles d’affichage de l’interface bénévole](../docs/user_interface.md#disponibilités-des-bénévoles).
18. **Identité des administrateurs.** Les champs `first_name` et `last_name` (80
    caractères, nullable) sont ajoutés sur `admin_users`. Ils sont facultatifs, modifiables
    dans la page Compte via `PATCH /api/admin/auth/me` et affichés sous le libellé
    « Connecté » / « Connectée » dans la barre latérale. Le formulaire de création d’un
    administrateur permet aussi de les renseigner. Les colonnes sont ajoutées aux bases
    existantes par un `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.
19. **Rôles des administrateurs.** Le champ `role` (`admin` ou `super_admin`) distingue
    l’**Administrateur** (planning, bénévoles, profil) de l’**Administrateur principal**
    (ajout de comptes et modification des horaires). Le premier compte et le compte
    `ADMIN_EMAIL` sont promus administrateur principal ; les autres comptes sont
    administrateurs par défaut. Les routes de création/liste des comptes et de
    modification des horaires sont réservées au rôle principal, et les entrées Horaires
    et gestion des comptes sont masquées aux administrateurs standards. La colonne est
    ajoutée aux bases existantes par un `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.
20. **Déploiement staging.** Le workflow `.github/workflows/deploy-staging.yml`
    exécute les tests/lint, publie les images backend/frontend sur GHCR, puis déploie
    via SSH sur le VPS derrière Traefik. Le Compose `docker-compose.staging.yml`
    utilise une base PostgreSQL interne, le SMTP OVH pour les courriels et un seul
    routeur public HTTPS. L’environnement GitHub `staging` porte les secrets SSH ; le fichier
    `.env.staging` reste uniquement sur le serveur. La production reste hors périmètre.
21. **Prénom et nom des bénévoles.** La fiche bénévole stocke uniquement `first_name` et
    `last_name`, deux colonnes obligatoires de 50 caractères maximum (limite validée par
    l’API et la base). Il n’existe plus de colonne `name` : le nom complet « Prénom Nom »
    est calculé pour les plannings, liens et courriels. Dans l'administration, les listes
    de bénévoles et d'administrateurs sont affichées par prénom puis nom. Les comptes sans
    prénom figurent à la fin. Le formulaire d’administration demande deux champs distincts, et
    le script de démonstration renseigne les deux. Aucune migration des données
    historiques : les bases de développement et de staging sont recréées puis repeuplées
    avec `seed_demo.py`.
22. **Planning par demi-journées.** La vue administration présente une carte par jour,
    avec deux listes : **Matin** (avant 13:00) et **Après-midi** (dès 13:00). Chaque
    bénévole y figure avec ses horaires réels, sans positionnement horaire, afin de rester
    lisible avec une quinzaine de personnes par créneau. Un créneau qui chevauche 13:00
    apparaît dans les deux listes. Les journées entières apparaissent sur fond vert dans
    les deux listes, sans bandeau séparé en haut de la journée. Les bénévoles sans réponse
    ne sont plus signalés dans cette vue (demande explicite de l'utilisateur). L’en-tête
    de chaque colonne affiche la date complète du jour et le nombre de personnes
    disponibles. Sur mobile, un sélecteur de jour
    affiche une journée à la fois ; sur ordinateur, les cinq cartes sont visibles et un
    filtre permet d'isoler un jour. Les sélecteurs affichent le jour de la semaine abrégé
    et le numéro du jour dans le mois. Les listes de présences et de repas sont triées par
    prénom puis nom. En vue semaine, les jours strictement antérieurs à
    aujourd'hui (heure de Paris) sont grisés. Leurs repas restent consultables, et le
    retrait ou la réinscription sont bloqués dans toutes les vues et par l'API.
    Le jour en cours reste modifiable par l'administration. Seuls les bénévoles actifs
    apparaissent dans le planning.
23. **Mot de passe administrateur.** La longueur minimale est fixée à **12 caractères**
    par une constante unique (`PASSWORD_MIN_LENGTH`), appliquée au compte initial
    (`ADMIN_PASSWORD`), à la création d'un compte et à la réinitialisation. Il n'existe
    plus de réglage d'environnement pour la modifier.
24. **Sauvegardes concurrentes.** Les enregistrements de période d'un même bénévole sont
    sérialisés par un verrou de ligne PostgreSQL (`SELECT … FOR UPDATE` sur le bénévole) :
    deux requêtes simultanées (double clic, deux appareils) ne violent plus les
    contraintes d'unicité ; la seconde attend puis met à jour la réponse, le dernier
    enregistrement l'emporte.
25. **Vérifications sur pull request.** Le workflow `.github/workflows/ci.yml` exécute le
    lint et les tests backend (PostgreSQL de service) ainsi que le lint et le build
    frontend à chaque pull request visant `main`. Aligné sur le job `tests` du workflow de
    staging (mêmes versions de Python/Node, mêmes commandes, actions épinglées par SHA),
    il rend la règle « ne jamais fusionner sans vérifications » effective avant la
    fusion. Les doublons assumés sont possibles : une PR puis le push de fusion relancent
    les deux workflows, ce qui reste préférable à une vérification après coup.
26. **Chiffrement SMTP.** Deux modes sont pris en charge : SMTPS (`SMTP_USE_SSL=true`,
    port 465, utilisé en staging) et STARTTLS sur un port en clair (587), négocié
    automatiquement avant toute authentification si le serveur l'annonce. Une
    authentification sans chiffrement disponible est **refusée** (`EmailDeliveryError`
    journalisée, aucun envoi) : les identifiants ne transitent jamais en clair. MailHog
    n'annonce pas STARTTLS et n'exige pas d'identifiants : le développement local reste
    inchangé.
27. **Limitation des connexions.** Après **5 échecs** de connexion sur une fenêtre
    glissante de **15 minutes**, `/api/admin/auth/login` répond **429** jusqu'à expiration.
    Le compte est suivi par adresse courriel **et** par IP (deux compteurs indépendants) :
    changer d'adresse IP ne contourne pas le compteur du compte. Une connexion réussie
    remet les deux compteurs à zéro. Le compteur vit **en mémoire** du processus : il
    suffit pour une petite équipe, mais il est remis à zéro au redémarrage et n'est pas
    partagé entre plusieurs workers ou instances. Seule la connexion est limitée : les
    routes bénévoles s'appuient sur leur jeton de 256 bits, et `/forgot-password` n'a pas
    été ajouté pour ne pas bloquer un utilisateur légitime.
28. **Envoi des courriels en arrière-plan.** `/api/admin/auth/forgot-password` remet la
    réponse **avant** d'envoyer le courriel (tâche d'arrière-plan Starlette) : le temps de
    réponse ne dépend plus du serveur SMTP et ne révèle donc plus si le compte existe.
    L'envoi du lien bénévole reste synchrone, car l'administration doit être informée
    immédiatement d'un échec (502).
29. **Clés dérivées séparées.** `SECRET_KEY` n'est plus utilisée directement : la signature
    des sessions et le chiffrement des liens utilisent deux clés dérivées par HKDF
    (domaines `emmaus.session.v1` et `emmaus.link.v1`). Changer `SECRET_KEY` invalide donc
    les sessions **et** rend illisibles les liens chiffrés : il faut les régénérer après une
    rotation. La base de développement est recréée par `seed_demo.py`, aucun lien existant
    n'a à être conservé.
30. **Deux demi-journées par jour.** Un jour comporte deux demi-journées indépendantes
    (`matin`, `apres_midi`). Chacune est soit vide, soit « demi-journée entière », soit un
    créneau horaire propre, et **porte son propre site**. **Deux créneaux au maximum par
    jour**, un par demi-journée : on ne peut pas en déclarer deux dans la même moitié.
    **La coupure est fixée à 13:00** : un créneau appartient au matin s'il commence avant,
    à l'après-midi s'il commence à 13:00 ou après ; un créneau ne peut pas la traverser.
31. **Sites différents dans une journée.** La règle « un seul site par jour » est
    **abrogée** au profit de « un seul site par demi-journée » : le matin peut être à Vairé
    et l'après-midi aux Essarts. Une demi-journée vide reprend le site par défaut du
    bénévole lorsqu'elle est renseignée. Le planning d'administration reste filtré par
    site : un bénévole disponible sur l'autre site n'y apparaît pas, car le choix du site
    appartient au bénévole. Le constat de revue « jour sur l'autre site affiché comme
    indisponible » est donc **clos sans modification** : ce comportement est voulu.
32. **Repas et journée complète.** Le repas de midi n'est servi qu'aux bénévoles qui font
    la **journée complète**, c'est-à-dire les **deux demi-journées renseignées sur un même
    site**. Il n'est pas lié aux horaires précis : un bénévole qui personnalise ses heures
    sur les deux demi-journées du même site y a droit, contrairement à celui qui change de
    site en cours de journée. Un bénévole venu une seule demi-journée n'y a pas droit.
33. **Modèle de données.** `day_availabilities` porte une colonne `half_day` ; l'unicité
    `uq_day_response_date` (jour seul) est remplacée par `uq_day_response_half` sur
    (`response_id`, `day_date`, `half_day`). La migration du `lifespan` est idempotente et
    convertit les lignes existantes en `matin`. Un jour sans aucune ligne reste distinct
    d'un jour « indisponible ». L'API `days[]` expose `matin` et `apres_midi` : une
    demi-journée absente ou `kind: "unavailable"` vaut indisponible, et `kind: "all_day"`
    signifie « jusqu'à/à partir de la coupure ». Les propositions sont calculées séparément
    par demi-journée.
34. **Interface bénévole : seconde demi-journée à la demande.** La ligne d'origine
    (« Toute la journée | Matin / Après-midi | Indisponible ») est conservée. Sous un jour
    déjà renseigné, un lien discret ouvre un second cadran avec ses propres horaires et son
    propre site ; il ne s'affiche que si les deux demi-journées **diffèrent réellement**
    (autre site ou horaires personnalisés), et **jamais** sur une journée déjà déclarée
    « toute la journée », qui couvre déjà les deux moitiés.
    Chaque cadran propose des heures de début et de fin indépendantes, bornées par les
    horaires du site et la coupure de 13:00. « Toute la journée » propose aussi une
    arrivée et un départ, initialisés aux bornes d'ouverture du site. Une présence
    continue personnalisée est enregistrée en deux créneaux contigus à 13:00 sur
    le même site et le planning reprend ses heures réelles. Une fin qui précède ou
    égale le début doit être corrigée avant l'enregistrement. Le bouton global enregistre
    les modifications manuelles. La barre
    d'enregistrement reste ancrée en bas de l'écran sur ordinateur comme sur mobile, pour
    éviter de faire défiler la page jusqu'en bas après une modification d'une journée haute.
    Elle se teinte en vert dès qu'une modification n'est pas enregistrée. Le bouton
    **Enregistrer** reste grisé tant qu'aucune modification n'a été faite, et redevient vert
    (action disponible) dès qu'un changement intervient ; il repasse au gris après
    l'enregistrement.
35. **Administration : second affichage du planning en bandes horaires.** Quand une seule
    journée est affichée (filtre par jour sur ordinateur, ou jour sélectionné sur mobile),
    deux onglets apparaissent au-dessus du panneau : **Liste** (l'affichage d'origine sur
    deux demi-journées, inchangé) et **Planning**. L'onglet Planning trace une échelle
    horaire verticale de l'ouverture à la fermeture du site, avec la coupure de 13:00
    rappelée en pointillés, et une **bande verticale par présence** : elle démarre à l'heure
    d'arrivée, finit à l'heure de départ, et porte seulement les **initiales** en haut pour
    rester fine. Au survol, une infobulle donne le nom complet, les horaires et le courriel.
    Les bandes qui se chevauchent sont réparties en colonnes ajustées à la largeur du
    graphique. Quand l'espace se réduit, les initiales passent sur deux lignes puis
    sont masquées. L'onglet Liste permet de consulter les noms. Une présence qui
    traverse 13:00 est **découpée en deux bandes** (les initiales ne figurent que sur la
    première) pour ne pas traverser la ligne médiane. La journée complète suit les horaires
    déclarés ou, par défaut, toute l'ouverture du site. L'infobulle est rendue dans un
    portail, au-dessus du tracé et hors
    de la zone qui défile horizontalement, et se replace pour rester entièrement visible :
    au-dessus de la bande quand celle-ci touche le bas de la fenêtre, décalée à gauche
    quand elle touche le bord droit. Elle est aussi accessible au clavier (bandes
    focalisables). Le repas n'est plus une ligne par personne : il devient un **bloc
    unique** à la hauteur de 12:30–13:30 indiquant le nombre de personnes inscrites ; le
    retrait d'un bénévole du repas reste possible par l'infobulle de sa bande. Ce second
    affichage évoluera encore.

36. **Administration : gestion des administrateurs séparée du compte.** Le compte personnel
    (prénom, nom, genre, mot de passe, déconnexion) reste dans l'onglet **Compte**, désormais
    accessible sans distinction de rôle et sans la gestion des autres comptes. La liste des
    administrateurs et la création d'un nouveau compte passent dans une page **Administrateurs**
    dédiée, accessible depuis la navigation sous **Bénévoles**, réservée à l'administrateur
    principal (entrée masquée pour les autres rôles, et redirection vers le planning si l'URL
    est saisie directement). Les fonctionnalités existantes sont conservées à l'identique.
37. **Administration : page « À propos ».** Une entrée **À propos** de la même facture que
    les autres liens de navigation est placée juste sous **Compte**, pour tous les rôles (et
    reprise dans la barre du bas sur mobile). La page indique que l'application et
    l'hébergement sont proposés gracieusement par Neodelphis, studio d'ingénierie en
    intelligence artificielle, avec un lien vers le site,
    et la **version** affichée en bas. Pour l'instant la version lue est celle de
    `frontend/package.json` (`0.1.0`) ; la mise en production fera foi par un **tag git**, qui
    deviendra alors la source de la version.
38. **Propositions visibles depuis l'accès rapide de démonstration.** Le raccourci de la
    page de connexion liste désormais **Marie Dupont**, **Paul Durand** et **Fatima Benali**
    (par prénom et nom, indépendamment de l'adresse générée), au lieu des trois premiers
    bénévoles par ordre alphabétique : Youssef Amrani et Michel Bernard n'avaient aucun
    historique, donc aucune proposition. Marie (historique régulier) et Paul (historique en
    créneaux) montrent le préremplissage, Fatima reste le témoin « sans réponse ». Quand
    Paul a déjà répondu à la semaine prochaine, ses propositions apparaissent la semaine
    suivante. Les jours ouverts sans réponse peuvent être préremplis, y compris après un
    enregistrement partiel et un rechargement. **Valider** enregistre
    directement la proposition du jour. Le bouton **Enregistrer** applique les
    modifications manuelles des autres jours, conservées en brouillon entre-temps.
    Les créneaux proposés sont bornés par les horaires actuels du site et par la
    coupure de 13:00. La demi-journée est déterminée par l'heure de début du
    créneau historique. Une proposition sans recouvrement avec ces horaires est
    ignorée. Si deux créneaux tombent dans la même demi-journée, un seul est retenu.
39. **Bouton proposé signalé en jaune.** Sur un jour prérempli, **seul le bouton qui porte
    la valeur proposée** change d'apparence : fond jaune clair (`amber-100`) et liseré jaune
    plus foncé (`amber-500`) autour. Par exemple, une proposition du samedi après-midi ne
    colore que le bouton **Après-midi** ; les autres boutons gardent leur style habituel, et
    le cadre du jour n'est pas teinté. Quand la valeur proposée est sélectionnée, l'ambre
    remplace la bordure du choix (vert pour une journée entière, bleu pour une
    demi-journée) et l'icône prend la teinte ambre. Ce marquage disparaît **dès que le
    bénévole agit sur le jour** : au premier clic, y compris sur « Valider », le
    bouton reprend la couleur de son type (vert pour une journée entière,
    bleu pour une demi-journée) et le bandeau se retire ; les autres jours proposés
    gardent le leur jusqu'à leur propre décision. Après l'enregistrement, plus aucun
    jour n'est démarqué : la période s'affiche comme une réponse, avec le badge
    « Réponse enregistrée », et la référence de comparaison est rechargée pour que le
    bouton Enregistrer redevienne inactif. Au retour sur la page, les jours répondus
    apparaissent avec ces mêmes couleurs. Seuls les jours réellement préremplis
    portent ce marquage (un jour déjà répondu ne l'est jamais).

## Validation effectuée

- `pytest` : 157 tests backend, exécutés avec PostgreSQL (conteneur Docker).
- Propositions et accès rapide : tests frontend de `buildPeriodDrafts` (préremplissage,
  période déjà répondue, jour sans historique, rangement matin/après-midi, deux créneaux
  dans la même moitié, journée complète, jours clôturés) et tests d'API vérifiant la liste
  du raccourci et les propositions réellement renvoyées pour Marie et Paul. Parcours
  vérifié dans Chromium : validation de la proposition, ajustement d'un horaire puis
  enregistrement, la ligne enregistrée correspondant au choix modifié.
- Propositions en jaune : vérification Chromium sur ordinateur (1280 px) et mobile
  (390 px), confirmant que seul le bouton proposé reçoit le fond jaune clair et le liseré
  ambre (samedi après-midi, jeudi matin, journée entière), que le cadre et les autres
  boutons restent inchangés, que le marquage disparaît dès le premier clic sur le jour
  proposé, qu'il reste absent après l'enregistrement (bouton Enregistrer inactif), et
  qu'après un rechargement la journée validée apparaît « toute la journée » en vert.
- `ruff check app tests scripts` : aucune erreur.
- `npm run lint` : aucune erreur ni avertissement.
- `npm test` : tests frontend (Vitest), exécutés aussi par la CI depuis la PR de tests du planning.
- `npm run build` : compilation TypeScript et build Vite réussis.
- `python backend/scripts/smoke_test.py` : API, PostgreSQL, MailHog et Nginx validés
  de bout en bout sur une pile reconstruite depuis un volume vierge.
- Vérifications Chromium (bureau et mobile) : connexion, planning par demi-journées,
  filtre par jour, sélecteur mobile, listes denses (16 bénévoles), création,
  modification et suppression d'un bénévole, enregistrement d'une disponibilité,
  modification des horaires, création d'un compte, sélection du site par
  l'administration, mémorisation du dernier site, choix d'un autre site par le bénévole
  et filtrage des plannings par site. Les horaires et le rattachement des repas au site
  sont couverts par les tests d'API.
- Création d'un compte administrateur et réinitialisation de mot de passe vérifiées.
- Sites : tests API sur la liste des sites, le site par défaut, le choix de l'autre site,
  la mémorisation du dernier site, le filtrage du planning et l'indépendance des horaires.
- Jeu de démonstration `backend/scripts/seed_demo.py` : une vingtaine de bénévoles
  (20 actifs et un désactivé) dont une journée à 15 bénévoles sur un même site, pour
  vérifier l'affichage des journées chargées. Les périodes (historique, en cours et
  suivante) sont recalculées à partir de la date du jour. Les profils historiques
  restent couverts (propositions, réponses enregistrées, sans réponse, semaine suivante
  disponible, créneaux variés, lien désactivé) et les tests vérifient la densité par
  jour, l'ancrage sur la date du jour et le respect des pas de 30 minutes. Les liens
  sont affichés à l'exécution et ne sont pas versionnés. Le script crée aussi un
  compte administrateur normal de démonstration (`admin.test@demo.emmaus.fr`)
  documenté dans le README.
- Repas : tests API sur l'inscription par défaut, le retrait, la réinscription, le refus
  pour un jour qui n'est pas « toute la journée » et la réinitialisation du retrait quand
  la journée change de type ou de site.
- Genre administrateur : tests API sur la création avec genre, la modification via `PATCH
  /me`, le refus d'une valeur inconnue et l'affichage conditionnel « Connecté » /
  « Connectée » vérifié dans Chromium.
- Identité administrateur : tests API sur la modification du prénom et du nom, et
  vérification Chromium de l’affichage sous « Connecté » dans la barre latérale.
- Rôles administrateur : tests API des accès autorisés/interdits et vérification
  Chromium des interfaces Administrateur et Administrateur principal.
- Prénom/nom des bénévoles : tests API de création, mise à jour, champs obligatoires,
  limite de 50 caractères et tri par nom de famille, puis vérification Chromium des deux
  champs dans la fiche.
- Déploiement staging : `docker compose --env-file .env.staging.example -f
  docker-compose.staging.yml config` et `actionlint` validés localement ; premier
  déploiement à effectuer après configuration des secrets et du serveur.
- Interface bénévole : vérification Chromium des jours clôturés masqués, du bandeau
  d'information retiré, des options Matin/Après-midi empilées et des horaires ajustables.
- Genre des bénévoles : tests API sur la création, la modification, l'absence de genre
  historique et le refus d'une valeur inconnue ; formulaire et badge vérifiés dans
  Chromium.
- Vérification de l'administration dans un Firefox sans extension (Playwright) : aucun
  message dans la console, un seul script externe chargé, aucune requête `file://`.
  Les avertissements CSP `sandbox eval` observés dans un Firefox équipé d'extensions
  proviennent d'un script injecté par une extension, pas de l'application.

## Points d'attention restants

- Vérifier la rotation de `SECRET_KEY` : les liens existants restent valides par leur
  empreinte, mais l'administration ne peut plus les copier ni les renvoyer avant
  régénération.
- Ajouter des migrations versionnées (Alembic) avant tout déploiement distant.
- Décider des limites de sécurité pour un usage hors réseau local (limitation des essais
  de connexion, en-têtes supplémentaires, sauvegardes).
- Étendre la couverture des tests frontend (Vitest en place depuis les tests du planning) ;
  la feuille de route initiale ne demandait que lint et build.

## Rapport final

### Fait

- Socle Docker Compose local : PostgreSQL 16, API FastAPI, interface React/Vite servie par
  Nginx, MailHog, base de test et documentation.
- Modèle de données complet : administrateurs, jetons de réinitialisation, bénévoles,
  liens chiffrés, réponses et jours, horaires d'ouverture.
- Authentification administrateur, comptes multiples, réinitialisation de mot de passe
  par courriel, invalidation des sessions, premier compte initialisé par `.env`.
- API et interface bénévole : lien personnel, périodes mardi–samedi, clôture à 23 h 59 la
  veille, jour vide / toute la journée / créneau de 30 minutes, propositions historiques.
- Administration : bénévoles, liens (copie, envoi, révocation, régénération), planning
  par jour avec listes matin/après-midi, journées entières reprises dans les deux listes,
  **repas de midi avec retrait confirmé et réinscription**, filtres par jour, horaires,
  comptes administrateurs.
- Validation : 56 tests backend, lint, build, test de fumée Docker et vérifications
  navigateur mobile/bureau.

### En attente

1. **Interprétation des périodes visibles** : le samedi, la période en cours étant
   entièrement close, seules les quatre suivantes sont affichées. Confirmez-vous ce
   comportement, ou faut-il toujours afficher cinq périodes en commençant par la prochaine ?
2. **Historique des propositions** : seules les périodes **achevées** (samedi antérieur à
   aujourd'hui) sont utilisées. Confirmez-vous que la période en cours ne doit jamais
   servir d'historique, même pour préremplir une période future ?
3. **Vue historique** : l'administration peut consulter les quatre périodes passées, la
   période courante et les périodes ouvertes. Faut-il remonter plus loin en V1 ?
4. **Identité visuelle** : la palette vert Emmaüs / pierre et la mise en page sont à
   valider avec vous ; les écrans peuvent être ajustés sans impact fonctionnel.
5. **Sécurité hors réseau local** : la V1 ne limite pas les tentatives de connexion et
   n'ajoute pas de second facteur. Confirmez-vous que ces sujets restent hors périmètre
   jusqu'au déploiement distant ?
6. **Migrations** : faut-il introduire Alembic dès maintenant ou le réserver à la phase de
   déploiement ?
7. **Tests frontend** : **Vitest est retenu** pour les fonctions pures (le runbook et la CI
   l'exécutent via `npm test`). Playwright reste à décider pour les parcours d'interface.
8. **Coupure matin/après-midi** : elle est fixée à **13:00**. Faut-il la placer à 12:00,
   ou préférer un autre découpage ?
9. **Horaire du repas** : il est fixé à **12:30–13:30**. Faut-il le rendre configurable ou
   choisir un autre créneau ?

### Informations d'accès locales

Les identifiants du premier administrateur et les secrets locaux sont dans `.env`, qui
n'est pas versionné. Ils sont créés aléatoirement dans cet environnement de travail.
