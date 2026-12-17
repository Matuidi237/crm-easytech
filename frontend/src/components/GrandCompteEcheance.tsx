import type { EtatGrandCompte } from "../api";
import { useLangue } from "../i18n";

/**
 * Le temps qu'il reste sur un grand compte.
 *
 * Même objet des deux côtés du dispositif : le commercial y lit ce qu'on
 * attend de lui, le responsable y lit ce qu'il doit arbitrer. Un seul endroit
 * pour décider de la couleur et du mot, sinon les deux écrans finissent par
 * dire la même chose différemment.
 */

export const CLASSE_ETAT: Record<EtatGrandCompte, string> = {
  EN_COURS: "gc-sain",
  BIENTOT_ECHU: "gc-alerte",
  EN_ARBITRAGE: "gc-echu",
  LIBERE: "gc-libere",
};

export function PastilleEtat({ etat }: { etat: EtatGrandCompte }) {
  const { t } = useLangue();
  return <span className={`gc-pastille ${CLASSE_ETAT[etat]}`}>{t(`gc.etat.${etat}`)}</span>;
}

export function Delai({ etat, joursRestants }: { etat: EtatGrandCompte; joursRestants: number | null }) {
  const { t, nombre } = useLangue();

  if (etat === "LIBERE" || joursRestants === null) {
    return <span className="gc-delai gc-libere">{t("gc.horsDispositif")}</span>;
  }

  /* Le retard se dit en positif : « 12 jours de retard » se lit mieux que
     « moins douze jours », et c'est ce que le responsable cherche du regard. */
  if (joursRestants < 0) {
    return (
      <span className="gc-delai gc-echu">
        <strong>{nombre(Math.abs(joursRestants))}</strong> {t("gc.joursDeRetard")}
      </span>
    );
  }

  return (
    <span className={`gc-delai ${CLASSE_ETAT[etat]}`}>
      <strong>{nombre(joursRestants)}</strong> {t("gc.joursRestants")}
    </span>
  );
}

/**
 * La part du cycle déjà consommée.
 *
 * Bornée à cent pour cent : au-delà de l'échéance la barre reste pleine, et
 * c'est le libellé de retard qui porte l'information. Une barre qui déborde
 * ne dit rien de plus et casse l'alignement de la liste.
 */
export function JaugeCycle({
  joursRestants,
  dureeJours,
}: {
  joursRestants: number | null;
  dureeJours: number;
}) {
  if (joursRestants === null) return null;
  const consomme = Math.min(100, Math.max(0, ((dureeJours - joursRestants) / dureeJours) * 100));
  const classe = joursRestants < 0 ? "gc-echu" : joursRestants <= 21 ? "gc-alerte" : "gc-sain";
  return (
    <div className="gc-jauge" aria-hidden="true">
      <span className={`gc-jauge-remplie ${classe}`} style={{ width: `${consomme}%` }} />
    </div>
  );
}
