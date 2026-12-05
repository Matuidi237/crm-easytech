import { useMemo } from "react";
import type { VenteCommercial } from "../api";
import { useLangue, type CleTraduction } from "../i18n";
import { IconCheck, IconEdit } from "./Icons";

/**
 * Les ventes d'un commercial, groupées par mois.
 *
 * Un tableau de quarante lignes identiques ne dit rien : ni quand l'activité a
 * eu lieu, ni ce qui mérite d'être regardé. Le groupement par mois rend la
 * chronologie lisible, et l'en-tête de chaque mois porte son total, qui est le
 * chiffre qu'on vient chercher.
 *
 * Trois choses sont mises en avant, les autres reculent :
 *   - le client, qui identifie la ligne mieux qu'une référence ;
 *   - le montant, qui est la raison d'être de l'enregistrement ;
 *   - le bénéfice, et surtout son absence, écrite « à chiffrer » et non zéro.
 * La référence, la quantité et la commission restent lisibles mais pâles : on
 * les consulte, on ne les balaie pas.
 *
 * Une ligne déjà commissionnée ne se corrige plus : le bouton disparaît et une
 * pastille dit pourquoi, plutôt que de laisser découvrir le refus au moment
 * d'enregistrer.
 */
export default function HistoriqueVentes({
  ventes,
  onEditer,
}: {
  ventes: VenteCommercial[];
  onEditer: (vente: VenteCommercial) => void;
}) {
  const { t, nombre, montant, montantCompact, date, locale } = useLangue();

  /* Groupées par mois, du plus récent au plus ancien. Les ventes arrivent
     déjà triées, on conserve donc l'ordre d'apparition au lieu de retrier. */
  const mois = useMemo(() => {
    const groupes = new Map<string, VenteCommercial[]>();
    for (const v of ventes) {
      const cle = v.dateVente.slice(0, 7);
      if (!groupes.has(cle)) groupes.set(cle, []);
      groupes.get(cle)!.push(v);
    }
    return [...groupes.entries()].map(([cle, lignes]) => ({
      cle,
      libelle: new Date(`${cle}-01T00:00:00`).toLocaleDateString(locale, {
        month: "long",
        year: "numeric",
      }),
      lignes,
      total: lignes.reduce((s, v) => s + v.montant, 0),
      aChiffrer: lignes.filter((v) => v.benefice === null).length,
    }));
  }, [ventes, locale]);

  return (
    <div className="hv">
      {mois.map((m) => (
        <section className="hv-mois" key={m.cle}>
          {/* L'en-tête du mois porte son total : c'est le seul chiffre qu'on
              cherche en parcourant un historique, et l'additionner de tête
              ligne à ligne était la seule façon de l'obtenir. */}
          <header className="hv-tete">
            <span className="hv-tete-nom">{m.libelle}</span>
            <span className="hv-tete-compte">{nombre(m.lignes.length)}</span>
            <span className="hv-tete-total" title={montant(m.total)}>
              {montantCompact(m.total)}
            </span>
            {m.aChiffrer > 0 && (
              <span className="hv-tete-alerte" title={t("rc.sansCoutInfo")}>
                {t("rc.sansCoutCourt", { n: nombre(m.aChiffrer) })}
              </span>
            )}
          </header>

          <div className="hv-colonnes" aria-hidden>
            <span>{t("fc.colClient")}</span>
            <span>{t("fc.colProduit")}</span>
            <span className="num">{t("fc.colQuantite")}</span>
            <span className="num">{t("fc.colMontant")}</span>
            <span className="num">{t("fc.colBenefice")}</span>
            <span className="num">{t("fc.colCommission")}</span>
            <span />
          </div>

          <ul className="hv-lignes">
            {m.lignes.map((v) => {
              const verrouillee = Boolean(v.commissionVerseeLe);
              return (
                <li className="hv-ligne" key={v.id}>
                  <span className="hv-client">
                    <span className="hv-client-nom">{v.clientNom}</span>
                    <span className="hv-sous">
                      {date(v.dateVente)}
                      {v.referenceCommande ? ` · ${v.referenceCommande}` : ""}
                    </span>
                  </span>

                  <span className="hv-produit">
                    <span className="hv-produit-nom">{v.produit}</span>
                    {v.nature && (
                      <span className={`hv-nature hv-nature-${v.nature.toLowerCase()}`}>
                        {t(`nature.${v.nature}` as CleTraduction)}
                      </span>
                    )}
                  </span>

                  <span className="num hv-qte">{nombre(v.quantite)}</span>

                  <span className="num hv-montant" title={montant(v.montant)}>
                    {montantCompact(v.montant)}
                  </span>

                  {/* Null quand la direction n'a pas renseigné le prix d'achat.
                      On l'écrit : un zéro se lirait comme une vente sans marge,
                      ce qui est une information, alors qu'on n'en a aucune. */}
                  <span className="num hv-benefice">
                    {v.benefice === null ? (
                      <span className="hv-pastille hv-pastille-attente">{t("ve.aChiffrer")}</span>
                    ) : (
                      <span
                        className={`hv-pastille ${
                          v.benefice >= 0 ? "hv-pastille-positif" : "hv-pastille-negatif"
                        }`}
                        title={montant(v.benefice)}
                      >
                        {v.benefice >= 0 ? "+" : ""}
                        {montantCompact(v.benefice)}
                      </span>
                    )}
                  </span>

                  <span className="num hv-commission" title={montant(v.commission)}>
                    {montantCompact(v.commission)}
                  </span>

                  <span className="hv-action">
                    {verrouillee ? (
                      /* Une icône et non le mot « Commission versée » : la
                         colonne fait trente-six pixels, le texte s'y pliait à
                         la verticale. L'infobulle porte l'explication, et
                         l'intitulé reste lisible par un lecteur d'écran. */
                      <span className="hv-verrou" title={t("hv.verrouInfo")}>
                        <IconCheck size={15} />
                        <span className="sr-only">{t("hv.verrou")}</span>
                      </span>
                    ) : (
                      /* Visible au survol seulement, comme la rangée d'actions
                         d'une liste de tâches : une colonne de boutons tirerait
                         l'œil plus que les chiffres qu'elle accompagne. */
                      <button
                        type="button"
                        className="hv-editer"
                        onClick={() => onEditer(v)}
                        aria-label={t("hv.corrigerLigne", { produit: v.produit })}
                      >
                        <IconEdit size={15} />
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
