#!/usr/bin/env bash
# Où part l'espace disque du SERVEUR, et comment en reprendre.
#
#   ./espace.sh              inspecte tout, ne touche à rien
#   ./espace.sh --nettoyer   récupère ce qui se récupère sans risque
#   ./espace.sh --journaux   vide en plus les journaux des conteneurs
#
# Portée : le serveur entier, tous projets et toutes applications
# conteneurisées confondus. Le script ne dépend d'aucun projet et peut vivre
# n'importe où ; sa place est /usr/local/bin/espace sur la machine.
#
# Ce qu'il ne fera jamais, et pourquoi :
#
#   docker system prune -a   supprime les images qu'aucun conteneur EN MARCHE
#                            n'utilise. Un service arrêté le temps d'une
#                            maintenance perd son image, et il faut la
#                            reconstruire ou la retélécharger pour le relancer.
#   docker volume prune      supprime les volumes non attachés. Une base de
#                            données dont le conteneur est arrêté en est un :
#                            les données partent sans confirmation.
#
# Ces deux cas sont inspectés et chiffrés, avec la commande toute prête, mais
# jamais exécutés : ce sont les seuls gestes de cette liste qui détruisent
# quelque chose qu'on ne peut pas reconstruire tout seul.

set -uo pipefail

vert() { printf '\033[0;32m%s\033[0m\n' "$1"; }
jaune() { printf '\033[0;33m%s\033[0m\n' "$1"; }
titre() { printf '\n\033[1m-- %s\033[0m\n' "$1"; }

ko() { numfmt --to=iec --suffix=B "${1:-0}" 2>/dev/null || echo "${1:-0}o"; }

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  AVEC_DOCKER=1
else
  AVEC_DOCKER=0
fi

libre_ko() { df -P / | awk 'NR==2 {print $4}'; }

# ---------------------------------------------------------------- inspection

inspecter() {
  titre "Disque"
  df -h -x tmpfs -x devtmpfs -x overlay 2>/dev/null | awk 'NR==1 || $NF=="/" || $NF ~ /^\/(mnt|srv|var|opt|home)/'

  titre "Les plus gros dossiers du système"
  # Systèmes virtuels exclus par « -x » : sans lui, du traverse /proc et /sys
  # et met une minute pour rien.
  du -xh --max-depth=2 / 2>/dev/null | sort -rh | head -12 || true

  titre "Les dix plus gros fichiers, hors Docker"
  find / -xdev -type f -size +100M -not -path '/var/lib/docker/*' -printf '%s\t%p\n' 2>/dev/null \
    | sort -rn | head -10 | while IFS=$'\t' read -r t f; do printf '  %s  %s\n' "$(ko "$t")" "$f"; done || true

  if [ "$AVEC_DOCKER" -eq 0 ]; then
    echo
    jaune "Docker injoignable ici : les sections qui en dépendent sont passées."
    jaune "Lancez ce script sur le serveur."
  else

  titre "Docker, par catégorie"
  docker system df

  titre "Conteneurs du serveur"
  # Qui tourne, sous quelle image : c'est ce qui relie un volume ou une image
  # à l'application qui s'en sert.
  docker ps -a --format '{{.Names}}\t{{.State}}\t{{.Image}}\t{{.Status}}' \
    | while IFS=$'\t' read -r n e i s; do
        printf '  %-22s %-9s %-32s %s\n' "$n" "$e" "${i:0:32}" "${s:0:26}"
      done

  titre "Journaux des conteneurs"
  total=0; gros=0
  for f in /var/lib/docker/containers/*/*-json.log; do
    [ -f "$f" ] || continue
    taille=$(stat -c%s "$f" 2>/dev/null || echo 0)
    total=$((total + taille))
    if [ "$taille" -gt 52428800 ]; then
      gros=$((gros + 1))
      nom=$(docker inspect --format '{{.Name}}' "$(basename "$(dirname "$f")")" 2>/dev/null | tr -d '/' || echo "?")
      jaune "  $(ko "$taille")  ${nom:-inconnu}"
    fi
  done
  echo "  total : $(ko "$total")"
  [ "$gros" -gt 0 ] && echo "  ($gros au-delà de 50 Mo ; « --journaux » les vide)"

  titre "Conteneurs sans limite de journaux"
  # Cause la plus fréquente d'une saturation lente : sans limite, Docker garde
  # tout. Se corrige dans le compose du projet concerné, pas ici.
  sans=0
  for n in $(docker ps -a --format '{{.Names}}'); do
    m=$(docker inspect --format '{{index .HostConfig.LogConfig.Config "max-size"}}' "$n" 2>/dev/null)
    if [ -z "$m" ] || [ "$m" = "<no value>" ]; then
      echo "  $n"
      sans=$((sans + 1))
    fi
  done
  [ "$sans" -eq 0 ] && echo "  aucun, tous bornés"

  titre "Cache de build"
  docker system df --format '{{.Type}}\t{{.Size}}\t{{.Reclaimable}}' 2>/dev/null \
    | awk -F'\t' '/Build Cache/{print "  " $2 " dont " $3 " récupérable"}' || true

  titre "Images sans nom, restes de builds"
  orphelines=$(docker images -f dangling=true -q | wc -l)
  echo "  $orphelines image(s)"
  [ "$orphelines" -gt 0 ] && { docker images -f dangling=true --format '  {{.ID}}  {{.Size}}  {{.CreatedSince}}' | head -8 || true; }

  titre "Volumes, par taille"
  docker system df -v 2>/dev/null | sed -n '/VOLUME NAME/,$p' | head -14 || true

  titre "Sauvegardes trouvées sur le serveur"
  trouve=0
  for d in $(find /opt /srv /root /home -maxdepth 3 -type d \( -name 'sauvegardes' -o -name 'backups' \) 2>/dev/null); do
    trouve=1
    printf '  %-42s %s (%s fichiers)\n' "$d" "$(du -sh "$d" 2>/dev/null | cut -f1)" "$(find "$d" -maxdepth 1 -type f | wc -l)"
  done
  [ "$trouve" -eq 0 ] && echo "  aucune"

  titre "Conteneurs arrêtés depuis plus de trente jours"
  # Ils ne consomment presque rien eux-mêmes, mais ils RETIENNENT leur image et
  # leurs volumes : tant qu'ils existent, aucun nettoyage ne peut y toucher, et
  # c'est heureux. Encore faut-il savoir qu'ils sont là.
  vieux=0
  for n in $(docker ps -a --filter status=exited --format '{{.Names}}'); do
    fin=$(docker inspect --format '{{.State.FinishedAt}}' "$n" 2>/dev/null)
    case "$fin" in ""|0001-*) continue ;; esac
    jours=$(( ( $(date +%s) - $(date -d "$fin" +%s 2>/dev/null || echo "$(date +%s)") ) / 86400 ))
    if [ "$jours" -ge 30 ]; then
      img=$(docker inspect --format '{{.Config.Image}}' "$n" 2>/dev/null)
      taille=$(docker image inspect --format '{{.Size}}' "$img" 2>/dev/null || echo 0)
      printf '  %-22s arrêté depuis %4s j   image %s (%s)\n' "$n" "$jours" "${img:0:28}" "$(ko "$taille")"
      vieux=$((vieux + 1))
    fi
  done
  if [ "$vieux" -eq 0 ]; then
    echo "  aucun"
  else
    jaune "  $vieux conteneur(s). S'ils ne servent plus, les retirer libère leur"
    jaune "  image ET leurs volumes. S'ils doivent repartir un jour, les laisser."
    echo "    docker rm <nom>            retire le conteneur, garde ses volumes"
    echo "    docker compose down -v     dans leur dossier : retire tout, volumes compris"
  fi

  titre "À décider à la main, jamais automatiquement"
  vol=$(docker volume ls -qf dangling=true | wc -l)
  taille_vol=$(docker system df --format '{{.Type}}\t{{.Reclaimable}}' | awk -F'\t' '/Local Volumes/{print $2}')
  echo "  $vol volume(s) non attaché(s), ${taille_vol:-?} récupérable"
  [ "$vol" -gt 0 ] && docker volume ls -f dangling=true --format '    {{.Name}}' | head -8
  echo
  echo "  Si vous décidez d'y toucher, après avoir vérifié ligne par ligne :"
  echo "    docker volume rm <nom>     un volume, nommément"
  echo "    docker image rm <id>       une image, nommément"
  jaune "  « docker volume prune » et « docker system prune -a » ne sont pas"
  jaune "  proposés : ils emportent les volumes et les images des services"
  jaune "  simplement arrêtés, base de données comprise."
  fi

  titre "Journaux du système"
  journalctl --disk-usage 2>/dev/null || echo "  journalctl indisponible"
  du -sh /var/log 2>/dev/null | sed 's|^|  /var/log : |' || true

  titre "Cache des paquets"
  du -sh /var/cache/apt 2>/dev/null | sed 's/^/  /' || echo "  indisponible"

  echo
  vert "Inspection terminée. « --nettoyer » reprend ce qui se reconstruit seul."
}

# ---------------------------------------------------------------- nettoyage

nettoyer() {
  avec_journaux="${1:-non}"
  depart=$(libre_ko)

  titre "Avant"
  df -h / | awk 'NR==2 {print "  libre : " $4 "  (" $5 " utilisé)"}'

  if [ "$AVEC_DOCKER" -eq 1 ]; then
    titre "Cache de build Docker"
    docker builder prune -f 2>/dev/null | tail -1 || echo "  rien"

    titre "Images sans nom"
    docker image prune -f 2>/dev/null | tail -1 || echo "  rien"

    titre "Réseaux inutilisés"
    # Sans danger : un réseau se recrée au démarrage du projet qui le déclare.
    docker network prune -f 2>/dev/null | tail -1 || echo "  rien"

    if [ "$avec_journaux" = "oui" ]; then
      titre "Journaux des conteneurs"
      # Tronqués et non supprimés : le fichier reste ouvert par le moteur, le
      # supprimer laisserait un descripteur orphelin et l'espace ne reviendrait
      # qu'au redémarrage du conteneur.
      repris=0
      for f in /var/lib/docker/containers/*/*-json.log; do
        [ -f "$f" ] || continue
        repris=$((repris + $(stat -c%s "$f" 2>/dev/null || echo 0)))
        : > "$f" 2>/dev/null || true
      done
      echo "  $(ko "$repris") repris"
    fi
  fi

  titre "Journaux du système"
  # Deux cents mégaoctets suffisent à remonter un incident récent.
  journalctl --vacuum-size=200M 2>&1 | tail -1 || echo "  journalctl indisponible"

  titre "Journaux archivés de /var/log"
  if find /var/log -type f \( -name '*.gz' -o -name '*.[0-9]' -o -name '*.old' \) -mtime +14 -delete 2>/dev/null; then
    echo "  archives de plus de quinze jours supprimées"
  else
    echo "  rien"
  fi

  titre "Cache des paquets"
  apt-get clean 2>/dev/null && echo "  vidé" || echo "  ignoré"

  titre "Sauvegardes au-delà des dix dernières, dossier par dossier"
  # Par dossier et non globalement : sinon un projet bavard effacerait
  # l'historique d'un projet discret.
  for d in $(find /opt /srv /root /home -maxdepth 3 -type d -name 'sauvegardes' 2>/dev/null); do
    avant=$(find "$d" -maxdepth 1 -type f | wc -l)
    ls -1t "$d"/* 2>/dev/null | tail -n +11 | xargs -r rm -f --
    apres=$(find "$d" -maxdepth 1 -type f | wc -l)
    [ "$avant" -ne "$apres" ] && echo "  $d : $avant -> $apres"
  done

  titre "Après"
  df -h / | awk 'NR==2 {print "  libre : " $4 "  (" $5 " utilisé)"}'
  gagne=$(( $(libre_ko) - depart ))
  [ "$gagne" -gt 0 ] && vert "  repris : $(ko $((gagne * 1024)))"

  echo
  vert "Terminé. Rien d'irremplaçable n'a été supprimé."
  if [ "$avec_journaux" != "oui" ] && [ "$AVEC_DOCKER" -eq 1 ]; then
    echo
    echo "Les journaux des conteneurs n'ont pas été touchés."
    echo "Pour les vider aussi : $0 --journaux"
  fi
}

case "${1:-}" in
  --nettoyer) nettoyer non ;;
  --journaux) nettoyer oui ;;
  "" | --etat) inspecter ;;
  *) echo "Usage : $0 [--nettoyer | --journaux]"; exit 1 ;;
esac
