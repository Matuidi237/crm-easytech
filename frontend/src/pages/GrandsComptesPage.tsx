import { Link } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { useLangue } from "../i18n";
import { IconArrowLeft } from "../components/Icons";
import ArbitrageGrandsComptes from "../components/ArbitrageGrandsComptes";
import MesGrandsComptes from "../components/MesGrandsComptes";

/**
 * Les grands comptes, vus d'un côté ou de l'autre du dispositif.
 *
 * Une seule adresse pour les deux rôles : le commercial y lit ce qu'on attend
 * de lui, le responsable y tranche. Deux routes auraient obligé chaque lien
 * entrant à savoir qui le suit.
 */
export default function GrandsComptesPage() {
  const { t } = useLangue();
  const { peut } = useAuth();
  const arbitre = peut("grandsComptes.arbitrer");

  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/clients" className="lien-retour">
            <IconArrowLeft size={14} />
            {t("nav.clients")}
          </Link>
          <h1>{arbitre ? t("gc.arbitrageTitre") : t("gc.miensTitre")}</h1>
          <div className="page-sub">{arbitre ? t("gc.arbitrageSousTitre") : t("gc.miensSousTitre")}</div>
        </div>
      </div>

      <div className="card">{arbitre ? <ArbitrageGrandsComptes /> : <MesGrandsComptes />}</div>
    </>
  );
}
