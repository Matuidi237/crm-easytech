# Mise en service

Ce que fait l'outil au premier jour : les commerciaux saisissent leur
portefeuille, le responsable commercial leur fixe des objectifs, et tout le
monde demande des cotations au chef de projet. Rien d'autre n'est ouvert.

La base de production est vierge. Il n'y a donc rien à nettoyer, mais tout à
créer, et l'ordre compte.

## 1. Déployer

Sur le serveur, dans `/opt/crm` :

```bash
./scripts/deployer.sh
```

Le script sauvegarde la base, récupère le code, reconstruit et redémarre. Les
migrations s'appliquent seules au démarrage du backend.

## 2. Créer les comptes

Connexion avec `admin`, puis **Utilisateurs**.

Dans l'ordre, parce que chaque ligne dépend de la précédente :

1. **le responsable commercial** : rôle Responsable commercial, avec son pays ;
2. **les commerciaux** : rôle Commercial, **avec leur pays**, et rattachés au
   responsable commercial créé juste avant ;
3. **le chef de projet** : rôle Chef de projet. Son pays n'a pas d'effet, il ne
   vend rien.

### Le pays n'est pas un détail

Un commercial vend dans son pays. La fiche client qu'il enregistre est
rattachée à ce pays d'office, et le champ lui apparaît verrouillé. **Un
commercial créé sans pays produira des clients sans marché** : ils
n'apparaîtront sur aucune carte et ne compteront dans aucun territoire.

### Le rattachement non plus

Un commercial sans responsable sort du périmètre de son encadrement : le
responsable ne le verra pas dans ses chiffres et ne pourra pas lui fixer
d'objectif.

## 3. Cocher deux permissions

**Permissions**, rôle **Chef de projet**, deux cases à cocher :

| Capacité | Sans elle |
|---|---|
| `cotations.traiter` | la file des cotations lui est invisible, le module ne sert à rien |
| `ventes.cout` | personne ne peut renseigner les prix d'achat, et toutes les marges restent inconnues |

Elles ne sont pas accordées par défaut : le cahier des charges parle d'un « PM
habilité », ce qui suppose un choix et non une attribution automatique.

## 4. Un réglage côté Nginx Proxy Manager

Dans la configuration avancée du sous-domaine :

```
client_max_body_size 30m;
```

Sans lui, toute pièce jointe de cotation dépassant un mégaoctet est refusée par
le proxy avant d'atteindre l'application, avec une erreur que rien n'explique.

## 5. Vérifier avant d'annoncer

Dans cet ordre, avec un vrai compte de chaque rôle :

- un commercial crée un client : le pays doit être le sien, et verrouillé ;
- il enregistre une vente sur ce client ;
- il soumet une demande de cotation, qui doit s'afficher chez le chef de projet ;
- le chef de projet rend la cotation, le commercial la reçoit ;
- le responsable commercial voit la vente dans ses chiffres et fixe un objectif
  au commercial, qui doit le voir sur son agenda.

Si l'une de ces cinq étapes échoue, l'outil n'est pas en service.

## Ce qui n'est pas ouvert

- **Feuilles de temps** : annoncées « Bientôt disponible », la carte ne s'ouvre
  pas. La page existe et fonctionne, elle n'est pas présentée.
- **Module RH** : schéma seulement, aucun écran.
- **Projets, partenaires, campagnes** : écrans présents mais hors du parcours
  retenu pour la mise en service.

## Surveiller l'espace disque du serveur

`scripts/espace.sh` regarde le serveur entier, pas seulement ce projet : tous
les conteneurs, toutes les applications, les journaux, les caches. Il ne dépend
d'aucun projet et gagne à être copié une fois pour toutes :

```bash
install -m 755 /opt/crm/scripts/espace.sh /usr/local/bin/espace
espace              # inspecte, ne touche à rien
espace --nettoyer   # reprend ce qui se reconstruit seul
espace --journaux   # vide en plus les journaux des conteneurs
```

L'inspection montre le disque, les plus gros dossiers et fichiers, la
répartition Docker, la liste des conteneurs du serveur, la taille des journaux
par conteneur, **ceux qui n'ont aucune limite de journaux**, le cache de build,
les images sans nom, les volumes par taille et les dossiers de sauvegarde de
tous les projets.

Le nettoyage ne touche qu'à ce qui se reconstruit tout seul : cache de build,
images sans nom, réseaux inutilisés, journaux système au-delà de 200 Mo,
archives de `/var/log` de plus de quinze jours, cache apt, et les sauvegardes
au-delà des dix dernières **dossier par dossier**, pour qu'un projet bavard
n'efface pas l'historique d'un projet discret.

Deux commandes n'y figurent pas, délibérément. `docker system prune -a`
supprime les images qu'aucun conteneur **en marche** n'utilise : un service
arrêté le temps d'une maintenance perd son image. `docker volume prune`
supprime les volumes non attachés, dont une base de données au conteneur
arrêté. L'inspection les chiffre et donne la commande nommée à employer, la
décision reste humaine.

Les journaux des conteneurs de ce projet sont bornés à trois fichiers de dix
mégaoctets dans `docker-compose.yml`. La limite ne vaut que pour les conteneurs
recréés : un `docker compose up -d` suffit. Pour les autres applications du
serveur, l'inspection dit lesquelles n'ont pas de limite ; la correction se
fait dans leur propre fichier compose.

## Déménager vers un autre serveur

Voir `scripts/migrer-serveur.sh`. Sur l'ancien serveur :

```bash
./scripts/migrer-serveur.sh --exporter
```

L'archive produite contient la base entière et le fichier `.env`. Elle est
aussi sensible que le serveur : transférez-la, importez-la, puis supprimez-la
des deux machines.

Sur le nouveau serveur, après `git clone` et avant toute installation :

```bash
./scripts/migrer-serveur.sh --importer /opt/crm-demenagement-<date>.tar.gz
```

L'import refuse d'écrire par-dessus une base qui contient déjà des comptes. Il
compare les effectifs avant et après, et les affiche côte à côte.

Le sous-domaine ne bascule qu'ensuite, et l'ancien serveur ne s'éteint qu'une
fois la nouvelle instance vérifiée.
