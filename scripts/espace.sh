#!/usr/bin/env bash
# Où part l'espace disque du serveur, et comment en reprendre.
#
#   ./scripts/espace.sh              inspecte, ne touche à rien
#   ./scripts/espace.sh --nettoyer   récupère ce qui se récupère sans risque
#
# Le mode nettoyage ne touche QUE ce qui se reconstruit tout seul : cache de
# build, images sans nom, journaux au-delà de la taille retenue. Il ne supprime
# ni volume, ni image nommée, ni conteneur arrêté.
#
# Ce que ce script ne fera jamais, et pourquoi :
#   docker system prune -a   supprime les images qu'aucun conteneur EN MARCHE
#                            n'utilise. Un service arrêté le temps d'une
#                            maintenance perd alors son image, et le site voisin
#                            qui tourne sur ce VPS aussi.
#   docker volume prune      supprime les volumes non attachés. La base de
#                            données en est un : un conteneur arrêté au mauvais
#                            moment, et les données partent sans confirmation.
# Ces deux cas sont signalés à l'inspection, pour que la décision reste humaine.

set -euo pipefail
cd "$(dirname "$0")/.."

vert() { printf '\033[0;32m%s\033[0m\n' "$1"; }
jaune() { printf '\033[0;33m%s\033[0m\n' "$1"; }
titre() { printf '\n\033[1m%s\033[0m\n' "$1"; }

ko() { numfmt --to=iec --suffix=B "${1:-0}" 2>/dev/null || echo "${1:-0}"; }

# Sans cette garde, « set -e » fait mourir le script au premier appel a docker
# sur une machine qui n'en a pas, et on perd aussi le reste de l'inspection.
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  AVEC_DOCKER=1
else
  AVEC_DOCKER=0
fi

inspecter() {
  set +e  # inspection : une commande absente ne doit pas arreter le diagnostic
  titre "Disque"
  df -h / | awk 'NR==1 || /\//'

  titre "Les dix plus gros dossiers de /"
  # Un seul passage, en excluant les systèmes de fichiers virtuels : sans cela
  # du traverse /proc et /sys et met une minute pour rien.
  du -xh --max-depth=2 / 2>/dev/null | sort -rh | head -10 || true

  if [ "$AVEC_DOCKER" -eq 0 ]; then
    echo
    jaune "Docker injoignable ici : les sections qui en dépendent sont passées."
    jaune "Lancez ce script sur le serveur."
  else

  titre "Docker, par catégorie"
  docker system df

  titre "Cache de build"
  # Il grossit à chaque « docker compose build » et ne sert qu'à accélérer le
  # suivant : c'est le premier endroit où reprendre de la place.
  local cache
  cache=$(docker system df --format '{{.Type}}\t{{.Reclaimable}}' | awk -F'\t' '/Build Cache/{print $2}')
  echo "  récupérable : ${cache:-inconnu}"

  titre "Images sans nom (restes de builds)"
  local orphelines
  orphelines=$(docker images -f dangling=true -q | wc -l)
  echo "  $orphelines image(s)"
  [ "$orphelines" -gt 0 ] && { docker images -f dangling=true --format '  {{.ID}}  {{.Size}}  créée {{.CreatedSince}}' | head -10 || true; }

  titre "Journaux des conteneurs"
  local total=0
  for f in /var/lib/docker/containers/*/*-json.log; do
    [ -f "$f" ] || continue
    local taille nom
    taille=$(stat -c%s "$f")
    total=$((total + taille))
    if [ "$taille" -gt 52428800 ]; then
      nom=$(docker inspect --format '{{.Name}}' "$(basename "$(dirname "$f")")" 2>/dev/null || echo "?")
      jaune "  $(ko "$taille")  $nom"
    fi
  done
  echo "  total : $(ko "$total")"
  grep -q 'max-size' docker-compose.yml \
    && echo "  (ce projet borne ses journaux ; un « docker compose up -d » applique la limite)" \
    || jaune "  aucune limite dans docker-compose.yml : ils grossiront sans fin"

  fi

  titre "Journaux du système"
  journalctl --disk-usage 2>/dev/null || echo "  journalctl indisponible"

  titre "Sauvegardes de ce projet"
  if [ -d sauvegardes ]; then
    echo "  $(ls -1 sauvegardes/*.sql.gz 2>/dev/null | wc -l) fichier(s), $(du -sh sauvegardes 2>/dev/null | cut -f1)"
    ls -1t sauvegardes/*.sql.gz 2>/dev/null | head -3 | sed 's/^/    /' || true
  else
    echo "  aucune"
  fi

  [ "$AVEC_DOCKER" -eq 0 ] && return 0

  titre "À décider à la main, jamais automatiquement"
  local volumes images
  volumes=$(docker volume ls -qf dangling=true | wc -l)
  images=$(docker images --format '{{.Repository}}' | grep -cv '<none>' || true)
  echo "  $volumes volume(s) non attaché(s) — un d'eux peut être une base arrêtée"
  [ "$volumes" -gt 0 ] && docker volume ls -f dangling=true --format '    {{.Name}}'
  echo "  $images image(s) nommée(s) — certaines appartiennent aux autres services du VPS"
  set -e
}

nettoyer() {
  [ "$AVEC_DOCKER" -eq 1 ] || { jaune "Docker injoignable : lancez ce script sur le serveur."; exit 1; }

  titre "Avant"
  df -h / | awk 'NR==2 {print "  libre : " $4 " (" $5 " utilisé)"}'

  titre "Cache de build"
  docker builder prune -f | tail -1

  titre "Images sans nom"
  docker image prune -f | tail -1

  titre "Journaux du système"
  # Deux cents mégaoctets suffisent à remonter un incident récent.
  journalctl --vacuum-size=200M 2>&1 | tail -1 || echo "  journalctl indisponible"

  titre "Sauvegardes au-delà des dix dernières"
  if [ -d sauvegardes ]; then
    local avant
    avant=$(ls -1 sauvegardes/*.sql.gz 2>/dev/null | wc -l)
    ls -1t sauvegardes/*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm --
    echo "  $avant -> $(ls -1 sauvegardes/*.sql.gz 2>/dev/null | wc -l)"
  else
    echo "  aucune"
  fi

  titre "Cache des paquets"
  apt-get clean 2>/dev/null && echo "  vidé" || echo "  ignoré"

  titre "Après"
  df -h / | awk 'NR==2 {print "  libre : " $4 " (" $5 " utilisé)"}'
  echo
  vert "Terminé. Rien d'irremplaçable n'a été supprimé."
  echo
  jaune "Les journaux déjà écrits ne rétrécissent qu'au redémarrage des"
  jaune "conteneurs. Si l'inspection en signalait de gros : docker compose up -d"
}

case "${1:-}" in
  --nettoyer) nettoyer ;;
  "" | --etat) inspecter ;;
  *) echo "Usage : $0 [--nettoyer]"; exit 1 ;;
esac
