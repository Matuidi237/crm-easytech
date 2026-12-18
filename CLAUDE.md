# Repères pour travailler sur ce dépôt

**EasyTech ERP**, outil de gestion interne : clients, ventes et commissions,
projets, partenaires, campagnes, cotations, planning et feuilles de temps. Un
module RH est en cours. Déployé en **une instance par client**, jamais
mutualisé.

Le produit s'appelait « CRM Clients » jusqu'en novembre 2026. Le nom visible
vit dans `nav.marque` et le titre de `frontend/index.html`, et nulle part
ailleurs. Les noms d'infrastructure, eux, restent en `crm` : dépôt
`crm-easytech`, services `crm-backend` et `crm-frontend`, répertoire `/opt/crm`
sur le serveur, volume de la base. Les renommer casserait le déploiement en
place pour un gain cosmétique que personne ne voit.

## Commandes

```bash
cd backend && npm run dev      # API sur :4000, tsx watch
cd frontend && npm run dev     # interface sur :5173, Vite
```

```bash
cd backend && npx tsc --noEmit    # vérification des types
cd frontend && npx tsc --noEmit
```

```bash
cd backend && npx prisma migrate dev --name <nom>   # développement
cd backend && npx prisma migrate deploy             # production
```

Jeu de démonstration : `npm run demo:dg`, `:etat`, `:supprimer` depuis `backend`.

Il n'y a **aucun test automatisé**. La vérification se fait par le contrôle de
types des deux côtés, puis en ouvrant la page dans le navigateur. Ne pas
annoncer qu'une page fonctionne sans l'avoir regardée.

## Structure

- `backend/src/routes/` : une route par domaine, montée dans `index.ts` avec sa
  capacité requise.
- `backend/src/lib/` : les règles qui ne doivent exister qu'à un seul endroit.
  `commissions.ts` (barème), `ventes.ts` (marge et coût inconnu),
  `permissions.ts` (matrice et périmètre), `periodes.ts`, `activites.ts`,
  `pipeline.ts` (étapes et probabilités), `cotations.ts` (circuit et délais).
- `frontend/src/api.ts` : tous les appels et tous les types partagés.
- `frontend/src/vues.ts` : la navigation par rôle.
- `frontend/src/i18n/fr.ts` et `en.ts` : le français est la référence, l'anglais
  est contraint à la parité par le type.
- `frontend/src/styles.css` : feuille unique, pas de CSS par composant.

## Règles de gestion à ne pas contourner

**La commission porte sur le chiffre d'affaires**, et le taux dépend de la
nature de ce qui est vendu : 3 % sur le matériel, 5 % sur le service. Un taux
négocié sur un compte remplace le barème pour les deux natures. Tout cela vit
dans `backend/src/lib/commissions.ts` et nulle part ailleurs.

Elle portait sur le bénéfice jusqu'en décembre 2026. C'était plus juste en
théorie et inapplicable en pratique : le commercial ne connaît pas le prix
d'achat au moment où il enregistre sa commande, et sa commission restait donc
indéterminée pendant des semaines. Décision prise en connaissance du coût, une
vente à perte est désormais commissionnée comme une vente rentable et la masse
versée triple environ. La rentabilité reste surveillée par la marge, qui
continue d'être calculée partout, simplement elle ne commande plus la paie.

Conséquence à ne pas défaire : l'assiette des commissions s'accumule sur TOUTES
les lignes, y compris celles dont le coût manque (`caParNature` dans
`backend/src/lib/ventes.ts`). La ranger dans la branche « chiffré » priverait
silencieusement de commission toute vente en attente de son prix d'achat, ce
qui est exactement le problème qu'on vient de résoudre. Et `commissionDe()`
prend un nombre : le compilateur ne distinguera jamais une assiette d'une
marge, c'est à la relecture de le faire.

**La base client est centrale, et la force de vente n'en retranche rien.** Le
commercial et son responsable créent, importent, corrigent et consultent ; ni
l'un ni l'autre ne supprime, et ni l'un ni l'autre n'exporte. Ce qu'un
commercial verse dans la base appartient à l'entreprise, pas à lui : c'est la
même raison qui ferme l'export, un portefeuille partant avec son détenteur le
jour où celui-ci change d'employeur. La suppression reste à la direction, et
elle est définitive puisqu'il n'existe aucune corbeille.

Conséquence structurelle : `ImportJob.clients` est en **cascade**. Supprimer
un lot d'import efface donc toutes les fiches qu'il a versées. Cela se faisait
autrefois en silence, sur un écran qui laissait croire qu'on rangeait un
historique de fichiers ; les trois lots de la base de démonstration en portent
875, 411 et 328.

Le refus reste le comportement par défaut, et la route le maintient pour tout
appel ordinaire. L'administrateur peut l'outrepasser, lot par lot, en passant
`?avecFiches=<nom exact du fichier>` : l'écran lui fait retaper ce nom à la
main et annonce le nombre de fiches avant le geste. Ne jamais ramener cela à
une case à cocher ni à un `confirm()`, qui se cliquent tous deux sans lire ;
c'est la saisie du nom qui tient lieu de garde-fou, et elle seule.

Ce qui survit à ce geste et ce qui ne survit pas est dit à l'écran parce que
c'est contre-intuitif : les ventes et les cotations gardent le nom du client
en copie (`clientNom`) et restent donc lisibles, tandis que les décharges, les
grands comptes et les accès client partent en cascade avec la fiche.

**Un import n'écrit que ce qui apporte quelque chose.** Chaque fiche lue est
confrontée à la base avant écriture (`backend/src/lib/rapprochement.ts`), par
l'adresse mail, la raison sociale normalisée, le numéro, le site, puis le
domaine de messagerie. Trois issues : créer, compléter une fiche existante avec
ce qu'elle n'avait pas, ou ne rien faire. Une ligne qui ne dit rien de neuf est
ignorée, et c'est la règle qui empêche le troisième CIMENCAM.

Deux points à ne pas défaire. Un contact apporté **ne remplace jamais** celui
qui est en place : on ignore lequel est le bon, et écraser une coordonnée
vérifiée par celle d'un fichier serait la pire issue, donc la valeur
divergente rejoint `champsPersonnalises.contactsSupplementaires`. Et l'index
en mémoire retient les enrichissements au fil de la lecture, sans quoi un
fichier portant deux fois la même entreprise la complétait sur la première
ligne puis la recréait sur la seconde, faute de retrouver le numéro qu'il
venait lui-même d'apporter.

**Les colonnes ne se mappent plus à la main.** L'entête est lue d'abord, mots
vides retirés, puis mot à mot de gauche à droite parce qu'une entête annonce
son sujet avant de le qualifier (« Tel du gérant » est un téléphone). Le
contenu tranche ensuite, et il corrige l'entête pour le courriel et le site
seulement : une arobase ne trompe pas, un numéro se confond avec un montant en
francs CFA. Voir `backend/src/lib/extraction/`.

**La lecture reste locale, sans service externe.** Décision de décembre 2026 :
le portefeuille client ne sort pas de la machine. Cela fixe la limite du
module, qui lit ce qui est écrit et ne devine pas ce qui est dessiné. Un PDF
scanné ou une image sont refusés en clair, avec le motif, jamais silencieusement
vidés. Ne pas ajouter d'appel à une API tierce sans arbitrage de la direction.

**Les adresses de service sont signalées, jamais bloquées.** `contact@`,
`info@`, `sales@` et leurs variantes n'ouvrent aucune relation commerciale ;
l'écran le dit au commercial avant qu'il ne prospecte. Elles restent de bonnes
clés d'identification d'entreprise, le domaine étant propre à la maison, mais
une adresse chez un fournisseur grand public n'en est pas une : deux sociétés
partagent parfois la boîte gmail de leur gérant.

**L'import obéit aux mêmes règles que la saisie.** Un compte qui ne voit pas
toute la base importe dans son seul pays : le pays est réécrit après le
mapping, sinon la colonne du fichier reprend le dessus et la règle
territoriale se contourne par le volume. Le lot garde son auteur
(`importeParId`, `importeParNom`), sans quoi la liste des imports ne peut pas
être cloisonnée : elle a longtemps montré à tout compte connecté les noms de
fichiers de tous les autres.

**Un grand compte se garde par la vente, et son état ne se stocke pas.**
Dispositif applicable au 1er janvier 2027 : le responsable commercial désigne
dix comptes à fort potentiel par commercial. Sans vente du titulaire dans les
trois mois, le compte passe en arbitrage ; le responsable prolonge de quatre
semaines, une seule fois, ou le transfère. Une vente relance un cycle de trois
mois pleins depuis sa date.

L'échéance se calcule à la lecture (`backend/src/lib/grandsComptes.ts`), elle
n'est pas une colonne. Un statut en base aurait exigé une tâche de nuit pour
le faire basculer, et aurait menti entre deux passages : un compte échu serait
resté « en cours » à l'écran jusqu'au lendemain matin. Le volume le permet,
seize commerciaux fois dix comptes.

Trois points à ne pas défaire. La prolongation ne raccourcit jamais : si une
vente est tombée depuis, le cycle qu'elle ouvre l'emporte sur les quatre
semaines accordées. Seules comptent les ventes DU TITULAIRE sur ce client,
sinon la commande d'un collègue de passage sauverait un compte qu'il
n'entretient pas. Et un transfert emporte la fiche client avec lui, sans quoi
le précédent titulaire garderait un compte qu'il n'a plus à travailler.

La page Clients s'ouvre sur deux encarts, comme le calendrier : le
portefeuille et les grands comptes ne se consultent pas pour les mêmes
raisons, et le second est une page entière (`/clients/grands-comptes`) et non
un onglet dans une liste déjà longue. Le pied de chaque carte porte l'état du
moment, comptes échus compris : entrer pour découvrir qu'il y a urgence est
une étape de trop. Il n'existe pas de route `/clients/:id` ; un lien vers une
fiche pointe la liste filtrée, `/clients/portefeuille?recherche=<nom>`.

Le commercial sortant conserve le compte en lecture pendant l'arbitrage, et
peut encore y enregistrer une vente : c'est précisément ce qui doit peser dans
la décision du responsable. Le transfert exige un motif écrit, l'historique
(`MouvementGrandCompte`) étant ce qui rend un arbitrage défendable trois mois
plus tard.

**Une fiche sans personne à joindre n'est pas un prospect.** Le nom du
contact, son adresse électronique et son numéro deviennent obligatoires à la
création manuelle le **1er janvier 2027**, date alignée sur le dispositif des
grands comptes. La règle vit dans `backend/src/lib/contactRequis.ts`, et
l'interface en garde une copie dans `api.ts` faute de pouvoir importer le
serveur : les deux dates bougent ensemble, sans quoi l'écran exige ce que la
route accepte encore, ou l'inverse.

La cause tenait à la mise en page, pas à la bonne volonté : le nom du contact
vivait sous « plus de détails », à côté du site web et des notes, tandis que
le courriel et le numéro étaient en vue. Replié, il n'était presque jamais
rempli, et la base s'est garnie d'entreprises que personne ne savait appeler.
Les trois valeurs tiennent désormais dans un bloc nommé, en vue. Ne pas les
disperser de nouveau.

Trois points à ne pas défaire. L'exigence n'est pas rétroactive : une fiche
ancienne et incomplète se corrige sans devoir être complétée d'abord, sinon
corriger un numéro obligerait à retrouver un contact qu'on n'a pas sous la
main, et la correction n'aurait pas lieu. Mais ce qu'une fiche porte ne se
vide pas, sans quoi l'exigence se contourne en deux enregistrements. Et la
règle tient dans la route, l'écran ne protégeant rien.

L'import obéit à la même règle, ligne par ligne et non fichier par fichier :
une ligne qui créerait une fiche sans contact reçoit le verdict `INCOMPLET`
et n'est pas versée, le reste du fichier l'étant normalement. Rejeter le lot
entier aurait fait perdre les lignes correctes pour quelques lignes creuses.
L'écran le dit avant d'écrire, en nommant ce qui manque à chacune, pour que
le commercial complète son fichier et le reverse.

Seules les créations sont visées. Un enrichissement reste accepté même si le
fichier n'apporte aucun contact : il ajoute à une fiche qui existe déjà, et
le refuser perdrait l'apport sans rien gagner.

Un point à ne pas défaire dans `rapprochement.ts` : une ligne `INCOMPLET`
n'entre pas dans l'index des nouveaux. Si elle y entrait, une seconde ligne
complète portant la même entreprise serait prise pour le doublon d'une fiche
qui ne sera jamais créée, et l'entreprise se perdrait tout entière alors
qu'elle était joignable.

Les fiches déjà en base ne sont ni bloquées ni modifiées : la liste les
désigne. Un compte en tête de liste dit combien restent à compléter et les
isole d'un clic, une mention sous chaque nom ouvre la fiche concernée, et le
filtre « Contact » les retrouve. Le compteur se calcule sur le périmètre
visible en ignorant ce filtre, sinon il afficherait « tant sur tant » dès
qu'on le pose.

**Une décharge atteste un dépôt d'offre, et rien ne l'exige.** Le commercial
joint l'accusé de réception signé par le prospect à qui il a remis une offre
de services. PDF ou image, deux mégaoctets au plus : une décharge est une
page signée, scannée ou photographiée, et au-delà c'est une photo brute qui
passera aussi bien une fois réduite. Le champ est en vue dans le formulaire,
pas replié sous « plus de détails » : la pièce se joint au moment où on la
tient encore.

Jamais obligatoire, et c'est délibéré. Certains clients imposent un circuit
d'accusé de réception qui prend des semaines, d'autres signent sur place ;
bloquer l'enregistrement sur une pièce qui n'existe pas encore ferait perdre
la fiche plutôt que gagner la preuve. Le filtre « Offre déposée » et le compteur
de couverture répondent à la seule question qui compte : chez combien de
prospects une offre est-elle passée.

Trois points à ne pas défaire. Plusieurs décharges par client, et non une
colonne sur `Client` : un commercial dépose plusieurs offres au fil des
années, et remplacer la preuve de la première par celle de la seconde
effacerait ce qu'on garde. La suppression suit `clients.supprimer`, parce
qu'une décharge est une preuve et que la force de vente ne retranche rien de
la base ; qui s'est trompé de fichier en dépose un autre. Et le téléchargement
passe par `authedFetch`, jamais par un `href` : la route exige le jeton, qu'une
balise d'ancrage ne sait pas porter, et l'erreur ne se verrait qu'au clic.

À la création, la fiche part d'abord et la pièce ensuite : il n'y a pas encore
de client à qui la rattacher. Si le dépôt échoue, la fiche est déjà sauvée et
le commercial en est averti sans rien reperdre.

**Un coût absent n'est pas un coût nul.** Le commercial enregistre une commande
validée dans Zoho et ne connaît pas le prix d'achat ; la direction le renseigne
ensuite. Tant qu'il manque, la vente compte dans le chiffre d'affaires, dans
les objectifs et dans la commission, mais reste hors marge et hors classement
à la rentabilité. Chaque agrégat distingue donc le chiffre d'affaires total de
l'assiette chiffrée, seule base honnête d'un taux de marge. Voir
`backend/src/lib/ventes.ts`.

Un écran qui affiche un bénéfice de zéro là où le coût manque ment : il faut
écrire « à chiffrer ». Zéro se lit comme une vente sans marge, ce qui est une
information, alors qu'on n'en a aucune.

**La référence du document Zoho est unique sur tout le système.** C'est par elle
qu'une synchronisation automatique reconnaîtra un jour ce qui est déjà en base
au lieu de le recréer et de doubler le chiffre d'affaires.

**Affecter et prendre en charge sont deux opérations distinctes.** Toute
demande reçoit un responsable dès la soumission, par répartition automatique au
moins chargé (`backend/src/lib/affectation.ts`) ; la prise en charge est un
bouton, et c'est entre les deux que se loge l'attente qu'on veut mesurer.
Consulter une demande ne vaut pas prise de responsabilité. Les comptes de
supervision (DG, administrateurs) sont écartés de la répartition : ils peuvent
traiter une cotation, on ne leur en affecte jamais.

**Un seul responsable à la fois, et seul lui transmet la cotation.** Sans cette
règle, deux chefs de projet transmettent deux chiffrages du même dossier et le
commercial reçoit deux prix. Une réaffectation exige un motif, conserve
l'historique complet (`AffectationCotation`) et remet le dossier à prendre en
charge : garder « en traitement » laisserait croire que quelqu'un y travaille.

**Une demande de cotation ne sort du circuit que sur confirmation du
commercial.** Le chef de projet qui rend sa cotation la fait passer « traitée »,
pas « terminée » : tant que le demandeur n'a pas confirmé l'avoir reçue, elle
reste comptée comme en attente. C'est précisément cet angle mort qui a motivé
le module. Voir `backend/src/lib/cotations.ts`.

**Une notification ne stocke jamais son texte.** La table `Notification` est
générale et sert tous les modules ; elle garde un type stable (`cotation.affectee`)
et les valeurs qui rempliront la phrase, et l'interface la compose par la clé
`notif.<type>`. Écrire la phrase en base figerait le français au moment de
l'émission, alors que l'outil se lit aussi en anglais. Émission par `notifier()`
dans `backend/src/lib/notifications.ts`, qui ne lève jamais : un module ne doit
pas échouer parce que l'avis qui l'accompagne n'a pas pu s'écrire. Personne ne
s'avertit de ce qu'il vient de faire lui-même.

**L'urgence d'une cotation se déduit de son échéance, elle ne se saisit pas.**
Critique au-delà de l'échéance, Haute à un jour ou moins, Moyenne jusqu'à cinq
jours, Basse ensuite. Un champ de priorité libre finit coché « haute » par tout
le monde et cesse de trier quoi que ce soit.

**L'échéance d'une cotation est obligatoire et fixée par le commercial.** C'est
elle qui ordonne la file. Trier par date de soumission ferait passer une demande
sans enjeu avant un appel d'offres qui ferme vendredi. Le retard n'est compté
que tant que la cotation n'est pas rendue : le délai de réception appartient au
commercial, pas au chef de projet.

**Une précision se pose en mémo, elle ne renvoie pas le dossier.** Le renvoi
d'une cotation pour correction a été retiré de l'interface en décembre 2026 :
ce que le commercial voulait dire tenait presque toujours en une phrase
(« recommande plutôt le modèle supérieur », « le client est passé à 40
postes »), et renvoyer le dossier pour cela défaisait un travail rendu,
relançait le compteur de retard et faisait repayer le chiffrage. Le mémo
(`MemoCotation`, routes `/api/cotations/:id/memos`) s'écrit des deux côtés du
circuit, porte son auteur et sa date, et avertit l'autre bout. Chacun ne
corrige que les siens, et un dossier clôturé ne se commente plus.

Les colonnes `revisionDemandeeLe`, `motifRevision` et `nbRevisions` restent en
base, et la ligne d'historique qui les affiche aussi : des dossiers en portent
la trace, et les effacer réécrirait leur histoire. Le type d'avis
`cotation.revision` reste déclaré pour la même raison.

**Les références de cotation se numérotent sur le plus grand rang pris**, jamais
sur le nombre de lignes : une demande retirée ferait retomber le compteur sur
une référence déjà utilisée.

**Les pièces jointes des cotations sont stockées en base**, pas sur disque. Un
volume persistant oublié au déploiement perdrait les fichiers sans rien dire, et
la sauvegarde de la base les emporte avec elle. Liste fermée de types acceptés,
rien d'exécutable, et servies en `attachment` avec `nosniff`.

**Les activités des feuilles de temps sont du texte libre**, pas une
énumération. Les libellés déjà employés sont reproposés à la saisie, ce qui
regroupe les statistiques sans rien interdire. Même principe pour les postes et
les services côté RH.

**Le responsable commercial ne voit que son équipe dans les indicateurs.**
Son périmètre est lui-même plus les comptes dont il est le responsable
hiérarchique (`responsableId`), et il s'applique à toutes les routes de
`/api/direction`. Voir `backend/src/lib/perimetreVentes.ts`, qui teste le rôle
et non une capacité : une surcharge de permissions REMPLACE la matrice par
défaut, donc une capacité nouvelle n'atteindrait jamais les rôles déjà
surchargés en production et leurs tableaux de bord se videraient.

**Un objectif fixé à autrui n'engage que les siens.** `POST /api/planning/objectifs`
avec `pourUtilisateurId` exige `objectifs.fixerAutrui` ET l'appartenance à
l'équipe du demandeur. La capacité dit qu'on peut fixer un objectif, elle ne
dit pas à qui. L'enregistrement est un `upsert` : un seul objectif
d'encadrement par période et par date de début, le réenregistrer le remplace.

**Encadrer n'est pas administrer.** `objectifs.fixerAutrui` a été détachée de
`utilisateurs.gerer` en décembre 2026. Une seule capacité portait les deux
droits, si bien que le responsable commercial, qui doit engager ses vendeurs,
recevait au passage l'écran des comptes dans son menu. Ne pas les refondre :
le responsable commercial n'administre aucun compte, et la restriction « ceux
de son équipe seulement » qui vivait dans la route utilisateurs n'a plus
d'objet.

Conséquence pour toute capacité qu'on scinde : la matrice par défaut vit dans
le code, mais les **surcharges vivent en base et la remplacent**. Une migration
SQL doit donc reporter la nouvelle capacité sur les rôles surchargés qui
portaient l'ancienne, sinon ils perdent le droit sans que rien ne le dise.
Voir `prisma/migrations/20261205090000_objectifs_fixer_autrui`.

**Mise en service : quatre onglets, pour tous les rôles.** Tableau de bord,
portefeuille client, cotations, ventes. Les trois premiers se lisent, le
quatrième alimente : sans saisie des commandes validées, ni le chiffre
d'affaires, ni les objectifs, ni les classements, ni les commissions n'ont de
source. Pour le reste, décision d'adoption et non décision technique : un
outil qui s'ouvre sur onze entrées ne dit pas par où commencer. Seuls les
MENUS sont réduits (`MENU_RESTREINT` dans `frontend/src/vues.ts`), les routes
restent toutes montées et les écrans de détail s'atteignent depuis les
indicateurs. Conséquence à surveiller : un écran sans lien entrant depuis l'un
des quatre onglets devient inatteignable. C'est arrivé aux équipes, dont le
tableau de bord du DG ne comportait aucun lien ; la carte « Meilleur vendeur »
y mène désormais. Le pipeline et le planning du commercial sont dans ce cas et
attendent un arbitrage.

**Le chef de projet mesure du temps, pas de l'argent.** Il ne vend rien :
chiffre d'affaires, marge et commissions ne le concernent pas. Son tableau de
bord (`backend/src/routes/chefProjet.ts`, `frontend/src/pages/ChefProjetPage.tsx`)
compte sa charge et ses délais, et ne porte que les demandes dont il est le
responsable. Il peut consulter n'importe quel dossier, il n'est comptable que
des siens ; les mélanger lui ferait porter le retard d'un autre.

**Les colonnes `@db.Date` tronquent sur UTC.** Y écrire un minuit local décale
la date d'un jour à Douala. Toujours passer par `jourCalendaire()`, à l'écriture
comme à la lecture.

## Conventions

**Les commentaires disent pourquoi, pas quoi.** Le code dit déjà ce qu'il fait.
Un commentaire utile explique une décision, un piège évité, une alternative
écartée. En français, comme le reste.

**Toute chaîne visible passe par l'i18n**, dans les deux fichiers. Les nombres,
montants, dates et rangs passent par les fonctions de `useLangue()` : un taux
de 6,5 écrit en interpolation directe s'affiche « 6.5 % » en français.

**Jamais de tiret cadratin dans les textes livrés**, ni dans l'interface, ni
dans les messages de commit, ni dans les réponses.

**Les commandes données à l'utilisateur sont en syntaxe PowerShell**, pas bash.

**Attention aux collisions de classes CSS.** La feuille est unique et longue.
Vérifier qu'un nom n'existe pas déjà avant de l'ajouter ; l'erreur a été commise
trois fois, et une règle ajoutée pour une page en a cassé une autre.

**Langage visuel des pages d'analyse** : un panneau, exactement un chiffre héros
par vue, des tuiles sans glose sous l'intitulé, des tableaux classés où la part
est peinte en fond de ligne. Classes `panneau`, `heros-*`, `mesure-*`,
`tuiles`, `rangs`, `segmente`. Pas de sous-titre explicatif sous un titre qui se
suffit à lui-même.

**Git** : commit et push sans demander. Messages en français, sans tiret
cadratin, expliquant la raison du changement.

## Sécurité et accès

Les capacités sont déclarées dans `backend/src/lib/permissions.ts` et la matrice
par rôle vit **en base**, modifiable par l'interface. Le périmètre de données
(qui voit quelle ligne) est une fonction à part, `perimetreClients`.

Une capacité se crée dès qu'une donnée a une sensibilité propre. Exemples en
place : `clients.coordonnees` pour les adresses et téléphones, `ventes.cout`
pour le prix d'achat, que le commercial ne doit pas voir puisqu'il en déduirait
sa propre commission.

Faille connue, non corrigée : `requireAuth` ne vérifie que la signature du
jeton. Un compte supprimé ou désactivé garde l'accès jusqu'à expiration, douze
heures.

## Chantiers ouverts

- Module RH commencé au niveau du schéma seulement, sans écran. En attendant,
  la DRH ouvre l'application sur la file des cotations, seule chose qu'elle y
  suit.
- La capacité `cotations.affecter` n'est pas accordée au rôle Chef de projet
  par défaut, seulement à la direction et aux administrateurs. Le cahier des
  charges parle d'un « PM habilité » : une case à cocher dans l'écran des
  permissions suffit à la donner.
- L'écran « À chiffrer » compile mais n'a pas encore été ouvert dans un
  navigateur. La page Ventes, elle, l'a été en décembre 2026 : saisie d'une
  commande vérifiée de bout en bout, de la recherche du client à la ligne
  enregistrée. Le retrait d'une ligne passe par un `confirm()` natif et n'a
  pas pu être exercé automatiquement : reste à vérifier à la main.
- Registre de modules activables, utile à la fois pour la RH et pour la revente.
- Paramètres par instance (marque, devise, barème) encore en constantes de code.
- Le paquet JavaScript dépasse 500 ko et demandera un découpage.
- `/newsletters` et `/campagnes` se recouvrent, un arbitrage reste à faire.

Pour installer l'outil chez une autre entreprise, voir `docs/NOUVELLE-INSTANCE.md`.
