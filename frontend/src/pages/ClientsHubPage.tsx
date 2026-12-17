import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchClients, fetchGrandsComptes, fetchMesGrandsComptes } from "../api";
import { useAuth } from "../AuthContext";
import { useLangue } from "../i18n";
import { IconArrowRight, IconAward, IconUsers } from "../components/Icons";

/**
 * L'entrée du domaine client : le portefeuille d'un côté, les grands comptes
 * de l'autre.
 *
 * Même motif que le calendrier, et pour la même raison : deux usages qui ne se
 * mélangent pas méritent deux écrans, pas un onglet dans un écran déjà long.
 * Le pied de chaque carte porte l'état du moment, de sorte qu'on sache s'il
 * faut entrer avant d'y entrer. Un compte échu doit se voir depuis ici.
 */
export default function ClientsHubPage() {
  const { t, nombre } = useLangue();
  const { peut } = useAuth();
  const navigate = useNavigate();

  const arbitre = peut("grandsComptes.arbitrer");
  const [totalClients, setTotalClients] = useState<number | null>(null);
  const [gc, setGc] = useState<{ total: number; enArbitrage: number } | null>(null);

  useEffect(() => {
    // Une seule fiche suffit : c'est le total que la carte annonce.
    fetchClients({ pageSize: 1 } as never)
      .then((r) => setTotalClients(r.total))
      .catch(() => setTotalClients(null));

    const charger = arbitre
      ? fetchGrandsComptes().then((r) => ({
          total: r.comptes.filter((c) => c.etat !== "LIBERE").length,
          enArbitrage: r.comptes.filter((c) => c.etat === "EN_ARBITRAGE").length,
        }))
      : fetchMesGrandsComptes().then((r) => ({
          total: r.comptes.length,
          enArbitrage: r.enArbitrage,
        }));
    charger.then(setGc).catch(() => setGc(null));
  }, [arbitre]);

  const porteePortefeuille =
    totalClients === null
      ? t("commun.chargement")
      : t("clients.hubPortefeuillePortee", { n: nombre(totalClients) });

  const porteeGrandsComptes =
    gc === null
      ? t("commun.chargement")
      : gc.enArbitrage > 0
        ? t("clients.hubGcPorteeArbitrage", { n: nombre(gc.total), a: nombre(gc.enArbitrage) })
        : t("clients.hubGcPortee", { n: nombre(gc.total) });

  function Encart({
    vers,
    titre,
    libelle,
    portee,
    alerte,
    icone,
    classeIcone,
  }: {
    vers: string;
    titre: string;
    libelle: string;
    portee: string;
    alerte?: boolean;
    icone: React.ReactNode;
    classeIcone: string;
  }) {
    return (
      <button
        type="button"
        className="equipe-carte"
        onClick={() => navigate(vers)}
        aria-label={titre}
      >
        <div className="equipe-haut">
          <div className={`equipe-icone ${classeIcone}`}>{icone}</div>
          {/* Le nombre de comptes échus se dit sur la carte fermée : entrer
              pour découvrir qu'il y a urgence est une étape de trop. */}
          {alerte && <span className="pill pill-danger">{t("gc.aArbitrer")}</span>}
        </div>
        <div className="equipe-corps">
          <div className="equipe-titre">{titre}</div>
          <p className="equipe-libelle">{libelle}</p>
        </div>
        <div className="equipe-pied">
          <span className={`equipe-portee${alerte ? " equipe-portee-alerte" : ""}`}>{portee}</span>
          <span className="equipe-lien">
            {t("ag.ouvrir")}
            <IconArrowRight size={15} />
          </span>
        </div>
      </button>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t("nav.clients")}</h1>
          <div className="page-sub">{t("clients.hubSousTitre")}</div>
        </div>
      </div>

      <div className="equipes-grille">
        <Encart
          vers="/clients/portefeuille"
          titre={arbitre ? t("clients.hubPortefeuilleGroupe") : t("nav.portefeuille")}
          libelle={t("clients.hubPortefeuilleLibelle")}
          portee={porteePortefeuille}
          icone={<IconUsers size={22} />}
          classeIcone="equipe-icone-projet"
        />
        <Encart
          vers="/clients/grands-comptes"
          titre={arbitre ? t("gc.encartArbitrage") : t("gc.encartMiens")}
          libelle={arbitre ? t("clients.hubGcLibelleResp") : t("clients.hubGcLibelle")}
          portee={porteeGrandsComptes}
          alerte={(gc?.enArbitrage ?? 0) > 0}
          icone={<IconAward size={22} />}
          classeIcone="equipe-icone-vente"
        />
      </div>
    </>
  );
}
