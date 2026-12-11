# Interface utilisateur

## Disponibilités des bénévoles
- Le titre affiche la semaine civile du lundi au dimanche, par exemple « Du 14 au 20 décembre 2026 ». Les jours de service vont du mardi au samedi.
- Le sélecteur affiche deux semaines à la fois, avec une seule plage de dates par bouton, par exemple « 14 au 20 déc. ».
- Les chevrons sélectionnent la semaine précédente ou suivante et la placent à gauche, avec la semaine qui suit à droite. En fin de liste, les deux dernières semaines restent affichées et la dernière se sélectionne à droite. Si des modifications sont en cours, une confirmation précède le changement de semaine.
- Quand la semaine couvre deux mois, chaque date affiche son mois, en toutes lettres dans le titre (« Du 30 novembre au 6 décembre 2026 ») et en abrégé dans le sélecteur (« 30 nov. au 6 déc. »). Quand la semaine couvre deux années, le titre indique l’année de chaque date.
- Le chapeau contient le logo, « Votre espace personnel », le prénom et « Indiquez vos disponibilités ». Le titre et la navigation de la semaine se trouvent sur un fond gris clair aux coins supérieurs arrondis. Chaque jour est présenté dans un pavé blanc arrondi, avec 10 px de fond gris entre les jours. Le pavé affiche la date complète et l’état du jour, y compris les propositions à valider et les modifications à enregistrer. Tous les jours sont dépliés à l’ouverture d’une semaine. Chaque jour peut être replié individuellement et conserve ses saisies.
- Dans un jour ouvert, quatre choix de même largeur forment deux lignes : **Matin** et **Après-midi**, puis **Toute la journée** et **Indisponible**. Le sélecteur de site et le bouton **Présences** occupent une troisième ligne, alignée sur les mêmes colonnes et à la même hauteur de commande.
- Le bouton **Présences**, à côté du sélecteur de site, déplie les prénoms des bénévoles ayant déclaré une présence ce jour-là, sous **Matin** et **Après-midi**. La vue suit le site sélectionné et affiche les présences enregistrées sans les horaires individuels. Le sélecteur du second créneau propose la même action.
- Les deux sélecteurs d’horaires s’affichent directement pour une disponibilité. Le créneau principal affiche « Horaires », « de » et « à » dans le même style typographique, sur une ligne avec les deux sélecteurs. Un second créneau affiche aussi ses deux sélecteurs côte à côte. Les messages de validation s’affichent en dessous.
- **Matin** et **Après-midi** préremplissent les horaires du site. Les menus affichent les heures à la demi-heure et les bornes exactes de la demi-journée.
- Le bouton **Valider** enregistre la proposition du jour. Le bouton global **Enregistrer** applique les modifications manuelles.

## Typographie commune

Les espaces bénévole et administration utilisent une seule famille sans empattement, avec Inter en premier choix.

| Taille | Usage |
| --- | --- |
| 28 px | Titres de page (« Bonjour Marie », « Planning de la semaine ») |
| 20 px | Titres de section, de semaine sélectionnée et de fenêtre de dialogue |
| 16 px | Dates des jours en semi-gras, boutons, champs et données principales |
| 14 px | Badges, indications et messages secondaires |

Les tailles sont définies en `rem`. Sur les écrans étroits, les libellés des choix peuvent revenir à la ligne dans leur colonne.

## Administration

- Sur ordinateur, le libellé « Administration » figure dans la barre latérale, sous le logo Emmaüs et au-dessus des liens de navigation.
- Sur la page **Planning de la semaine**, le site et les dates figurent au-dessus du titre, par exemple « Vairé — Semaine du 8 au 12 décembre 2026 ».
- Dans **Horaires d’ouverture**, chaque jour comporte deux plages, **Matin** et **Après-midi**, avec un champ « de » et un champ « à » pour chacune. La fin du matin et la reprise de l’après-midi délimitent la pause.
- Sur la page **À propos**, la phrase « Application et hébergement proposés gracieusement par » précède la ligne de crédit. Cette ligne réunit l’icône IA, le lien « Neodelphis » et la description du studio.
- Les vues **Liste** et **Planning** affichent la date complète du jour (« Mardi 8 décembre ») et le nombre de personnes disponibles dans l’en-tête. La date peut passer à la ligne dans une colonne étroite. Les libellés « matin », « repas » et « après-midi » restent en minuscules.
- En vue **Liste**, chaque présence affiche le prénom et le nom à 14 px sur la première ligne et les horaires à 12 px sur la seconde. Si la colonne est étroite, le nom complet et les horaires restent lisibles au survol. Dans le bloc **Repas**, les noms sont à 14 px, la plage horaire et le compteur à 12 px. En vue **Planning**, les initiales restent compactes dans les bandes et l’infobulle affiche le nom complet et les horaires.

- Les vues **Liste** et **Planning** affichent la pause configurée pour le jour et le site. Le repas apparaît à cet horaire dans les deux vues.
