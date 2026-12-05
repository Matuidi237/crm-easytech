import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FichePays, fetchFichePays } from "../api";
import { useLangue } from "../i18n";
import { useFilAriane } from "../ContexteEntete";
import { initiales } from "../initiales";
import { CourbeEvolution } from "../components/Charts";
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
          {/* Une vraie courbe, graduée en montants : les colonnes disaient
              lequel des douze mois était le plus fort, elles ne disaient pas
              combien, ni si la trajectoire monte. */}
          <CourbeEvolution
            formatValeur={(v) => montantCompact(v)}
            points={fiche.parMois.map((p) => ({
              ...p,
              libelle: new Date(`${p.mois}-01T00:00:00`).toLocaleDateString(locale, {
                month: "short",
              }),
            }))}
          />
        </div>
      )}

      {/* Les commerciaux en encarts et non en tableau : le responsable ne vient
          pas comparer six colonnes, il vient voir qui porte ce marché et ouvrir
          la fiche de celui qui l'interroge. Un tableau classe, une fiche
          présente, et c'est une présentation qu'il faut ici. */}
      <div className="card">
        <div className="card-head">
          <div>
            <div className="card-title">{t("pays.equipeTitre")}</div>
            <div className="card-sub">{t("pays.equipeSousTitre")}</div>
          </div>
        </div>
        {fiche.commerciaux.length === 0 ? (
          <p className="empty-text">{t("pays.sansCommercial")}</p>
        ) : (
          <div className="vendeurs">
            {fiche.commerciaux.map((c) => {
              /* La part du marché, et non la part du maximum : la barre répond
                 à « combien de ce pays passe par lui », qui est la question du
                 responsable. Avec un seul vendeur elle est pleine, et c'est
                 exact. */
              const part =
                fiche.chiffreAffaires > 0
                  ? Math.round((c.chiffreAffaires / fiche.chiffreAffaires) * 100)
                  : 0;
              return (
                <article className="vendeur" key={c.id}>
                  {/* Le bandeau ne porte que l'action : posée dans le corps,
                      elle entrait en concurrence avec les chiffres, qui sont ce
                      qu'on vient lire. */}
                  <div className="vendeur-banniere">
                    <Link className="vendeur-ouvrir" to={`/equipes/commerciale/${c.id}`}>
                      {t("pays.ouvrirFiche")}
                    </Link>
                  </div>

                  <div className="vendeur-corps">
                    <header className="vendeur-tete">
                      <span className="vendeur-avatar" aria-hidden>
                        {initiales(c.nom)}
                      </span>
                      {/* La part du marché en jauge, à côté du visage : c'est
                          le poids de la personne sur ce pays, donc une
                          caractéristique d'elle avant d'être une mesure. */}
                      <span className="vendeur-jauge">
                        <span className="vendeur-jauge-cle">{t("pays.partCle")}</span>
                        <span className="vendeur-rail" title={t("pays.partMarche", { pct: nombre(part) })}>
                          <span className="vendeur-barre" style={{ width: `${part}%` }} />
                        </span>
                        <span className="vendeur-jauge-val">{nombre(part)}%</span>
                      </span>
                    </header>

                    <h3 className="vendeur-nom">{c.nom}</h3>
                    {/* Qui est basé ici et qui y vend sans y être affecté : la
                        distinction change ce que le responsable peut demander à
                        chacun. La date de dernière vente la suit, parce qu'un
                        rattachement sans vente récente est précisément ce qu'il
                        cherche. */}
                    <p className="vendeur-role">
                      {c.base ? t("pays.base") : t("pays.deplace")}
                      {c.derniereVente !== null && (
                        <> · {t("pays.derniereLe", { date: date(c.derniereVente) })}</>
                      )}
                    </p>

                    <dl className="vendeur-mesures">
                      {/* Le libellé reste le terme et la valeur sa définition,
                          l'ordre visuel est inversé par la feuille de style :
                          écrire la valeur dans le « dt » aurait rendu la liste
                          incompréhensible à un lecteur d'écran. */}
                      <div>
                        <dt>{t("rc.colCa")}</dt>
                        <dd title={montant(c.chiffreAffaires)}>
                          {c.chiffreAffaires === 0 ? "-" : montantCompact(c.chiffreAffaires)}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("rc.colBenefice")}</dt>
                        <dd title={c.benefice === 0 ? undefined : montant(c.benefice)}>
                          {c.benefice === 0 ? "-" : montantCompact(c.benefice)}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("rc.colVentes")}</dt>
                        <dd>{nombre(c.nbVentes)}</dd>
                      </div>
                    </dl>
                  </div>
                </article>
              );
            })}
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
