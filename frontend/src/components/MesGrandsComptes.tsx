import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { GrandCompte, fetchMesGrandsComptes } from "../api";
import { useLangue } from "../i18n";
import { IconAlert, IconArrowRight } from "./Icons";
import { Delai, JaugeCycle, PastilleEtat } from "./GrandCompteEcheance";

/**
 * Les grands comptes d'un commercial, et le temps qu'il lui reste.
 *
 * L'écran tient en une promesse : sur chaque compte, le commercial voit ce qui
 * lui reste avant que le compte ne parte en arbitrage. Le plus pressé est en
 * tête, parce que c'est ainsi qu'on travaille une liste, et parce qu'un compte
 * échu noyé au milieu de dix autres n'avertit personne.
 */
export default function MesGrandsComptes() {
  const { t, nombre, date, montantCompact } = useLangue();
  const [comptes, setComptes] = useState<GrandCompte[]>([]);
  const [attendu, setAttendu] = useState(10);
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    fetchMesGrandsComptes()
      .then((r) => {
        setComptes(r.comptes);
        setAttendu(r.attendu);
      })
      .catch((e) => setErreur((e as Error).message))
      .finally(() => setCharge(true));
  }, []);

  const enArbitrage = comptes.filter((c) => c.etat === "EN_ARBITRAGE");
  const bientot = comptes.filter((c) => c.etat === "BIENTOT_ECHU");

  if (erreur) {
    return (
      <div className="alert alert-error">
        <IconAlert /> {erreur}
      </div>
    );
  }

  if (charge && comptes.length === 0) {
    return (
      <div className="empty">
        <div className="empty-title">{t("gc.aucunCompteTitre")}</div>
        <p className="empty-text">{t("gc.aucunCompteTexte")}</p>
      </div>
    );
  }

  return (
    <>
      <div className="gc-entete">
        <div className="gc-compteur">
          <strong>{nombre(comptes.length)}</strong>
          <span>{t("gc.surAttendus", { n: attendu })}</span>
        </div>
        {enArbitrage.length > 0 && (
          <div className="alert alert-error gc-bandeau">
            <IconAlert />
            <div>
              <strong>
                {enArbitrage.length === 1
                  ? t("gc.enArbitrageTitreUn")
                  : t("gc.enArbitrageTitre", { n: enArbitrage.length })}
              </strong>
              <p className="alert-detail">{t("gc.enArbitrageTexteCommercial")}</p>
            </div>
          </div>
        )}
        {enArbitrage.length === 0 && bientot.length > 0 && (
          <div className="alert alert-warn gc-bandeau">
            <IconAlert />{" "}
            {bientot.length === 1
              ? t("gc.bientotEchusTexteUn")
              : t("gc.bientotEchusTexte", { n: bientot.length })}
          </div>
        )}
      </div>

      <div className="gc-liste">
        {comptes.map((c) => (
          <article key={c.id} className={`gc-carte ${c.etat === "EN_ARBITRAGE" ? "gc-carte-echue" : ""}`}>
            <div className="gc-carte-tete">
              <div className="gc-identite">
                <Link to={`/clients/portefeuille?recherche=${encodeURIComponent(c.client.nom)}`} className="gc-nom">
                  {c.client.nom}
                </Link>
                <div className="gc-meta">
                  {[c.client.ville, c.client.pays, c.client.secteurActivite].filter(Boolean).join(" · ")}
                </div>
              </div>
              <PastilleEtat etat={c.etat} />
            </div>

            <JaugeCycle joursRestants={c.joursRestants} dureeJours={90} />

            <div className="gc-carte-pied">
              <Delai etat={c.etat} joursRestants={c.joursRestants} />
              <div className="gc-reperes">
                {c.client.chiffreAffaires ? (
                  <span>{montantCompact(Number(c.client.chiffreAffaires))}</span>
                ) : null}
                {c.relanceParUneVente && c.derniereVente ? (
                  <span>{t("gc.derniereVente", { date: date(c.derniereVente) })}</span>
                ) : (
                  <span className="gc-sansVente">{t("gc.aucuneVente")}</span>
                )}
              </div>
            </div>

            {/* Ce que le commercial doit comprendre sans l'avoir appris : une
                vente relance le cycle. Dit sur le compte le plus menacé, pas
                sur tous, pour ne pas devenir un bruit de fond. */}
            {c.etat === "EN_ARBITRAGE" && (
              <p className="gc-note">{t("gc.noteArbitrage", { date: c.echeance ? date(c.echeance) : "" })}</p>
            )}
            {c.etat === "BIENTOT_ECHU" && (
              <p className="gc-note">{t("gc.noteBientot", { date: c.echeance ? date(c.echeance) : "" })}</p>
            )}

            <Link to={`/clients/portefeuille?recherche=${encodeURIComponent(c.client.nom)}`} className="gc-lien">
              {t("gc.ouvrirFiche")} <IconArrowRight size={13} />
            </Link>
          </article>
        ))}
      </div>
    </>
  );
}
