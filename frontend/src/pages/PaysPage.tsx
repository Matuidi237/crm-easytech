import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FichePays, fetchFichePays } from "../api";
import { useLangue } from "../i18n";
import { useFilAriane } from "../ContexteEntete";
import { EvolutionMensuelle } from "../components/Charts";
import Encarts from "../components/Encarts";
import BlocDepliable from "../components/BlocDepliable";
import { IconAlert, IconAward, IconCoins, IconTrend, IconUsers } from "../components/Icons";

/**
 * Le résumé d'un marché, atteint en cliquant un pays sur la carte.
 *
 * La carte répond à « où sommes-nous », cet écran à « qu'y faisons-nous ».
 * Il reprend donc l'ordre du tableau de bord à l'échelle d'un pays : les
 * chiffres, puis l'évolution, puis qui vend, puis à qui et quoi.
 *
 * Tous les chiffres portent sur ce marché et sur l'année en cours. Mêler le
 * total d'un commercial à son chiffre local aurait laissé croire que le pays
 * pèse plus qu'il ne pèse : la colonne des ventes du pays est la seule qui
 * compte ici, et le lien vers sa fiche donne le reste.
 */
export default function PaysPage() {
  const { iso } = useParams<{ iso: string }>();
  const { t, nombre, montant, montantCompact, date, locale } = useLangue();
  const [fiche, setFiche] = useState<FichePays | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (!iso) return;
    setFiche(null);
    setErreur(null);
    fetchFichePays(iso)
      .then(setFiche)
      .catch((e) => setErreur(e.message));
  }, [iso]);

  /* Retour au tableau de bord, d'où vient la carte. Appelé avant tout retour
     anticipé : c'est un hook, et la sortie doit rester disponible même si le
     marché ne se charge pas. */
  useFilAriane("/", t("pays.retour"), fiche?.nom);

  if (erreur) {
    return (
      <div className="card">
        <div className="empty">
          <div className="empty-icon">
            <IconAlert />
          </div>
          <div className="empty-title">{t("pays.introuvableTitre")}</div>
          <p className="empty-text" style={{ margin: 0 }}>
            {t("pays.introuvableTexte")}
          </p>
        </div>
      </div>
    );
  }

  if (!fiche) {
    return (
      <div className="card">
        <p className="muted-3" style={{ margin: 0 }}>
          {t("commun.chargementDonnees")}
        </p>
      </div>
    );
  }

  const actifs = fiche.commerciaux.filter((c) => c.nbVentes > 0).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{fiche.nom}</h1>
          <p className="page-sub">{t("pays.sousTitre", { annee: fiche.annee })}</p>
        </div>
      </div>

      <Encarts
        encarts={[
          {
            cle: "ca",
            ton: "bleu",
            label: t("rc.colCa"),
            valeur:
              fiche.chiffreAffaires === 0
                ? t("rc.aucuneVente")
                : montantCompact(fiche.chiffreAffaires),
            titre: montant(fiche.chiffreAffaires),
            note: t("pays.surNVentes", { n: nombre(fiche.nbVentes) }),
            icone: IconTrend,
          },
          {
            cle: "benefice",
            ton: "vert",
            label: t("rc.colBenefice"),
            valeur: fiche.benefice === 0 ? "-" : montantCompact(fiche.benefice),
            titre: montant(fiche.benefice),
            /* Le taux de marge porte sur les seules ventes chiffrées : le
               calculer sur toutes ferait baisser un taux que rien n'a fait
               bouger, au rythme des prix d'achat non saisis. */
            note:
              fiche.margePct === null
                ? t("pays.margeInconnue")
                : t("fc.beneficeNote", { marge: nombre(fiche.margePct) }),
            puce:
              fiche.ventesSansCout === 0
                ? undefined
                : {
                    texte: t("rc.sansCoutCourt", { n: nombre(fiche.ventesSansCout) }),
                    ton: "ambre",
                    titre: t("rc.sansCoutInfo"),
                  },
            icone: IconCoins,
          },
          {
            cle: "clients",
            ton: "neutre",
            label: t("rc.colClients"),
            valeur: nombre(fiche.nbClients),
            note: t("pays.clientsActifs", { n: nombre(fiche.clientsActifs) }),
            icone: IconUsers,
          },
          {
            cle: "commerciaux",
            ton: "ambre",
            label: t("pays.commerciaux"),
            valeur: nombre(fiche.commerciaux.length),
            note: t("pays.commerciauxActifs", { n: nombre(actifs) }),
            icone: IconAward,
          },
        ]}
      />

      {fiche.parMois.some((p) => p.ca > 0) && (
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">{t("pays.evolutionTitre")}</div>
              <div className="card-sub">{t("pays.evolutionSousTitre")}</div>
            </div>
          </div>
          <EvolutionMensuelle
            points={fiche.parMois.map((p) => ({
              ...p,
              libelle: new Date(`${p.mois}-01T00:00:00`).toLocaleDateString(locale, {
                month: "short",
              }),
            }))}
          />
        </div>
      )}

      {/* Les commerciaux d'abord : c'est par eux que le responsable agit, et
          chaque ligne ouvre la fiche complète de l'intéressé. */}
      <div className="table-card">
        <div className="card-head">
          <div>
            <div className="card-title">{t("pays.equipeTitre")}</div>
            <div className="card-sub">{t("pays.equipeSousTitre")}</div>
          </div>
        </div>
        {fiche.commerciaux.length === 0 ? (
          <p className="empty-text">{t("pays.sansCommercial")}</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>{t("rc.colCommercial")}</th>
                  <th className="num">{t("rc.colCa")}</th>
                  <th className="num">{t("rc.colBenefice")}</th>
                  <th className="num">{t("rc.colVentes")}</th>
                  <th>{t("rc.colDerniereVente")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {fiche.commerciaux.map((c) => (
                  <tr key={c.id}>
                    <td className="td-strong">
                      {c.nom}
                      {/* Qui est basé ici et qui y vend sans y être affecté :
                          la distinction change ce que le responsable peut
                          demander à chacun. */}
                      {!c.base && (
                        <span className="pill pill-neutral" title={t("pays.deplaceInfo")}>
                          {t("pays.deplace")}
                        </span>
                      )}
                    </td>
                    <td className="num" title={montant(c.chiffreAffaires)}>
                      {c.chiffreAffaires === 0 ? (
                        <span className="muted-3">-</span>
                      ) : (
                        montantCompact(c.chiffreAffaires)
                      )}
                    </td>
                    <td className="num" title={montant(c.benefice)}>
                      {c.benefice === 0 ? (
                        <span className="muted-3">-</span>
                      ) : (
                        montantCompact(c.benefice)
                      )}
                    </td>
                    <td className="num">{nombre(c.nbVentes)}</td>
                    <td>
                      {c.derniereVente === null ? (
                        <span className="muted-3">{t("rc.aucuneVente")}</span>
                      ) : (
                        date(c.derniereVente)
                      )}
                    </td>
                    <td className="num">
                      <Link className="cp-lien" to={`/equipes/commerciale/${c.id}`}>
                        {t("pays.ouvrirFiche")}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <BlocDepliable
        titre={t("pays.clientsTitre")}
        sousTitre={t("pays.clientsSousTitre")}
        compteur={t("pays.nClients", { n: nombre(fiche.clients.length) })}
      >
        <div className="table-scroll">
          <table className="table-nue">
            <thead>
              <tr>
                <th>{t("rc.colClient")}</th>
                <th className="num">{t("rc.colCa")}</th>
                <th className="num">{t("rc.colBenefice")}</th>
                <th className="num">{t("rc.colVentes")}</th>
              </tr>
            </thead>
            <tbody>
              {fiche.clients.map((c) => (
                <tr key={c.id ?? c.nom}>
                  <td className="td-strong">
                    {/* Vers la liste filtrée sur son nom, et non vers une
                        fiche : l'application n'a pas d'adresse par client, la
                        fiche s'ouvre depuis la liste. C'est la convention
                        qu'emploie déjà le contrôle des doublons. */}
                    {c.id === null ? (
                      c.nom
                    ) : (
                      <Link
                        className="cp-lien"
                        to={`/clients?recherche=${encodeURIComponent(c.nom)}`}
                      >
                        {c.nom}
                      </Link>
                    )}
                  </td>
                  <td className="num" title={montant(c.chiffreAffaires)}>
                    {montantCompact(c.chiffreAffaires)}
                  </td>
                  <td className="num" title={montant(c.benefice)}>
                    {c.benefice === 0 ? <span className="muted-3">-</span> : montantCompact(c.benefice)}
                  </td>
                  <td className="num">{nombre(c.nbVentes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </BlocDepliable>

      <BlocDepliable
        titre={t("pays.produitsTitre")}
        sousTitre={t("pays.produitsSousTitre")}
        compteur={t("pays.nProduits", { n: nombre(fiche.produits.length) })}
      >
        <div className="table-scroll">
          <table className="table-nue">
            <thead>
              <tr>
                <th>{t("rc.colProduit")}</th>
                <th className="num">{t("rc.colCa")}</th>
                <th className="num">{t("rc.colBenefice")}</th>
                <th className="num">{t("rc.colVentes")}</th>
              </tr>
            </thead>
            <tbody>
              {fiche.produits.map((p) => (
                <tr key={p.produit}>
                  <td className="td-strong">{p.produit}</td>
                  <td className="num" title={montant(p.chiffreAffaires)}>
                    {montantCompact(p.chiffreAffaires)}
                  </td>
                  <td className="num" title={montant(p.benefice)}>
                    {p.benefice === 0 ? <span className="muted-3">-</span> : montantCompact(p.benefice)}
                  </td>
                  <td className="num">{nombre(p.nbVentes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </BlocDepliable>
    </>
  );
}
