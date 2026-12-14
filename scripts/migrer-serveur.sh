#!/usr/bin/env bash
# Déménagement de l'instance vers un autre serveur, données comprises.
#
#   Sur l'ANCIEN serveur :   ./scripts/migrer-serveur.sh --exporter
#   Transfert du fichier :   scp crm-demenagement-*.tar.gz root@nouveau:/opt/
#   Sur le NOUVEAU :         ./scripts/migrer-serveur.sh --importer /opt/crm-demenagement-*.tar.gz
#
# L'archive contient la base entière ET le fichier .env. Le .env porte le secret
# JWT et le mot de passe de la base : sans lui, les sessions ouvertes tombent et
# la base restaurée refuse les connexions. C'est aussi pourquoi l'archive ne doit
# jamais traîner : elle est aussi sensible que le serveur lui-même, et le script
# le rappelle à chaque étape.
#
# L'import REFUSE d'écraser une base qui contient déjà des données. Un
# déménagement se fait vers une installation neuve, et un import par-dessus une
# base vivante mélangerait deux jeux de données sans qu'on puisse les séparer.

set -euo pipefail
cd "$(dirname "$0")/.."

vert() { printf '\033[0;32m%s\033[0m\n' "$1"; }
rouge() { printf '\033[0;31m%s\033[0m\n' "$1"; }
jaune() { printf '\033[0;33m%s\033[0m\n' "$1"; }

usage() {
  echo "Usage :"
  echo "  $0 --exporter              sur l'ancien serveur"
  echo "  $0 --importer <archive>    sur le nouveau serveur"
  exit 1
}

exporter() {
  [ -f .env ] || { rouge "Aucun fichier .env ici : rien à exporter."; exit 1; }

  local horodatage archive dossier
  horodatage=$(date +%F-%H%M)
  dossier=$(mktemp -d)
  archive="$PWD/crm-demenagement-$horodatage.tar.gz"

  echo "Arrêt des écritures…"
  # Le backend s'arrête, la base reste debout : un dump pris pendant que
  # quelqu'un enregistre une vente attraperait la moitié d'une transaction.
  docker compose stop backend web >/dev/null 2>&1 || true

  echo "Export de la base…"
  if ! docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' > "$dossier/base.sql"; then
    rouge "L'export a échoué. Le service est relancé, rien n'a été modifié."
    docker compose up -d >/dev/null
    rm -rf "$dossier"
    exit 1
  fi
  cp .env "$dossier/env"
  # Le compte des lignes sert de preuve au bout : on compare avec le nouveau.
  docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "
    select ''clients=''||(select count(*) from \"Client\")
        || '' ventes=''||(select count(*) from \"Vente\")
        || '' comptes=''||(select count(*) from \"Utilisateur\")
        || '' cotations=''||(select count(*) from \"DemandeCotation\")"' > "$dossier/compte.txt"

  tar -czf "$archive" -C "$dossier" base.sql env compte.txt
  chmod 600 "$archive"
  rm -rf "$dossier"

  echo "Redémarrage…"
  docker compose up -d >/dev/null

  echo
  vert "Archive prête : $archive ($(du -h "$archive" | cut -f1))"
  echo "Contenu : $(cat <<<"$(tar -xzOf "$archive" compte.txt)")"
  echo
  jaune "Elle contient le secret JWT et le mot de passe de la base."
  jaune "Transférez-la, importez-la, puis supprimez-la des DEUX serveurs."
  echo
  echo "  scp $archive root@<nouveau-serveur>:/opt/"
}

importer() {
  local archive="$1"
  [ -f "$archive" ] || { rouge "Archive introuvable : $archive"; exit 1; }

  local dossier
  dossier=$(mktemp -d)
  tar -xzf "$archive" -C "$dossier"
  [ -f "$dossier/base.sql" ] && [ -f "$dossier/env" ] || {
    rouge "Cette archive ne vient pas de --exporter."; rm -rf "$dossier"; exit 1;
  }

  # Garde-fou : on ne déverse pas une base par-dessus une autre.
  if [ -f .env ] && docker compose ps db 2>/dev/null | grep -q Up; then
    local lignes
    lignes=$(docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "select count(*) from \"Utilisateur\"" 2>/dev/null' || echo 0)
    if [ "${lignes:-0}" -gt 1 ]; then
      rouge "Cette installation contient déjà $lignes comptes."
      rouge "Un import par-dessus mélangerait deux jeux de données."
      echo "Repartez d'une installation neuve, ou videz-la sciemment avant."
      rm -rf "$dossier"
      exit 1
    fi
  fi

  echo "Mise en place du .env de l'ancien serveur…"
  # Le .env d'origine est repris tel quel : changer le secret JWT ou le mot de
  # passe de la base ferait tomber toutes les sessions et refuserait la
  # connexion à la base restaurée.
  [ -f .env ] && cp .env ".env.remplace-$(date +%F-%H%M)"
  cp "$dossier/env" .env
  chmod 600 .env

  echo "Démarrage de la base…"
  docker compose up -d db
  for i in $(seq 1 30); do
    docker compose exec -T db sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null 2>&1 && break
    [ "$i" -eq 30 ] && { rouge "La base ne démarre pas."; rm -rf "$dossier"; exit 1; }
    sleep 2
  done

  echo "Restauration…"
  docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q' < "$dossier/base.sql"

  echo "Construction et démarrage…"
  docker compose build
  docker compose up -d

  echo "Vérification…"
  for i in $(seq 1 40); do
    if docker compose exec -T backend node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      vert "  API opérationnelle"
      break
    fi
    [ "$i" -eq 40 ] && { rouge "L'API ne répond pas. Journaux :"; docker compose logs --tail 40 backend; exit 1; }
    sleep 2
  done

  echo
  echo "Attendu : $(cat "$dossier/compte.txt")"
  printf "Obtenu  : "
  docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "
    select ''clients=''||(select count(*) from \"Client\")
        || '' ventes=''||(select count(*) from \"Vente\")
        || '' comptes=''||(select count(*) from \"Utilisateur\")
        || '' cotations=''||(select count(*) from \"DemandeCotation\")"'
  rm -rf "$dossier"

  echo
  vert "Migration terminée. Comparez les deux lignes ci-dessus."
  echo
  jaune "Il reste à faire, dans cet ordre :"
  echo "  1. faire pointer le sous-domaine vers ce serveur (Nginx Proxy Manager) ;"
  echo "  2. se connecter et vérifier qu'une page de données s'affiche ;"
  echo "  3. éteindre l'ancien serveur, une fois seulement ;"
  echo "  4. supprimer l'archive des deux serveurs : rm -f $archive"
}

case "${1:-}" in
  --exporter) exporter ;;
  --importer) [ $# -ge 2 ] || usage; importer "$2" ;;
  *) usage ;;
esac
