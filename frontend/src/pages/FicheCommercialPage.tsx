import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { FicheCommercial, fetchFicheCommercial } from "../api";
import { useLangue, useLibelles } from "../i18n";
import { retourDe, useFilAriane } from "../ContexteEntete";
import { CourbeEvolution } from "../components/Charts";
import SuiviCommercial from "../components/SuiviCommercial";
import Encarts from "../components/Encarts";
import { initiales } from "../initiales";
import { IconAlert, IconAward, IconCoins, IconTrend } from "../components/Icons";

/**
 * Fiche d'un commercial.
 *
 * Trois chiffres qui tiennent en un regard, puis la matière qui les explique :
 * son évolution, puis chacune de ses ventes. Une commission se conteste, elle
 * doit donc être vérifiable ligne à ligne et pas seulement en total.
 */
export default function FicheCommercialPage() {
  const { id } = useParams<{ id: string }>();
  const { t, nombre, rang, montant, montantCompact, locale } = useLangue();
  const libelles = useLibelles();
  const [fiche, setFiche] = useState<FicheCommercial | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  /* Extrait du montage pour être rappelable : corriger une ligne de vente
     change tous les chiffres du haut, pas seulement la liste. Sans remise à
     null de la fiche, le rechargement se fait sans vider l'écran, ce qui
     évite un clignotement après une correction. */
  const charger = useCallback(() => {
    if (!id) return;
    setErreur(null);
    fetchFicheCommercial(id)
      .then(setFiche)
      .catch((e) => setErreur(e.message));
  }, [id]);

  useEffect(() => {
    setFiche(null);
    charger();
  }, [charger]);

  /* Le retour et le nom remontent dans la barre du haut, dont la moitié gauche
     est libre sur cette page. Appelé avant tout retour anticipé : c'est un
     hook, et il doit s'exécuter même pendant le chargement pour que la sortie
     reste disponible si la fiche échoue. */
  /* Le retour suit le chemin emprunté : cette fiche s'ouvre aussi bien depuis
     l'équipe commerciale que depuis un marché, et renvoyer toujours vers la
     liste obligeait à refaire tout le trajet par la carte. */
  const retour = retourDe(useLocation().state, {
    vers: "/equipes/commerciale",
    libelle: t("fc.retour"),
  });
  useFilAriane(retour.vers, retour.libelle, fiche?.membre.nomComplet);

  if (erreur) {
    return (
      <>
        <div className="card">
          <div className="empty">
            <div className="empty-icon">
              <IconAlert />
            </div>
            <div className="empty-title">{t("fc.introuvableTitre")}</div>
            <p className="empty-text" style={{ margin: 0 }}>
              {t("fc.introuvableTexte")}
            </p>
          </div>
        </div>
      </>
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

  const m = fiche.membre;

  return (
    <>
      {/* Entête d'identité : qui est cette personne, avant ce qu'elle produit. */}
      <div className="fiche-tete">
        <span className="avatar avatar-xl">{initiales(m.nomComplet)}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h1 className="fiche-nom">{m.nomComplet}</h1>
          <div className="fiche-meta">
            <span>{m.fonction || libelles.role(m.role)}</span>
            {m.pays && <span className="pill pill-brand">{m.pays}</span>}
            {!m.actif && <span className="pill pill-danger">{t("equipes.inactif")}</span>}
          </div>
          <div className="fiche-sous-meta">
            {m.email && <span>{m.email}</span>}
            <span>
              {m.responsable ? t("fc.rattacheA", { nom: m.responsable.nomComplet }) : t("fc.sansResponsable")}
            </span>
          </div>
        </div>
        {fiche.nbVentes > 0 && (
          <div className="fiche-rang">
            <div className="fiche-rang-valeur">
              {t("fc.rang", { rang: rang(fiche.rang), total: fiche.effectifEquipe })}
            </div>
            <div className="fiche-rang-label">{t("fc.partEquipe", { part: fiche.partEquipePct })}</div>
          </div>
        )}
      </div>

      {/* Les mêmes encarts que le pilotage et la fiche d'un marché : un
          responsable passe de l'un à l'autre, et trois écrans qui montrent des
          chiffres de vente dans trois dessins différents l'obligent à relire à
          chaque fois ce qu'il sait déjà. */}
      <Encarts
        encarts={[
          {
            cle: "ca",
            ton: "bleu",
            label: t("fc.ca"),
            valeur: montantCompact(fiche.chiffreAffaires),
            titre: montant(fiche.chiffreAffaires),
            note:
              fiche.nbVentes === 1
                ? t("fc.caNoteUn")
                : t("fc.caNote", { n: nombre(fiche.nbVentes), clients: nombre(fiche.nbClients) }),
            icone: IconTrend,
          },
          {
            cle: "benefice",
            ton: "vert",
            label: t("fc.benefice"),
            valeur: montantCompact(fiche.benefice),
            titre: montant(fiche.benefice),
            note: t("fc.beneficeNote", { marge: fiche.margePct }),
            icone: IconCoins,
          },
          {
            cle: "commissions",
            ton: "ambre",
            label: t("fc.commissions"),
            valeur: montantCompact(fiche.commissions),
            titre: montant(fiche.commissions),
            /* Un taux négocié remplace la grille : l'afficher à côté d'elle
               laisserait croire que les deux s'additionnent. */
            note:
              m.tauxNegociePct !== null
                ? t("fc.commissionsNote", { taux: nombre(m.tauxNegociePct) })
                : t("fc.commissionsBareme", {
                    materiel: nombre(m.bareme.MATERIEL),
                    service: nombre(m.bareme.SERVICE),
                  }),
            icone: IconAward,
          },
        ]}
      />

      {fiche.nbVentes > 0 && (
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">{t("fc.evolutionTitre")}</div>
              <div className="card-sub">{t("fc.evolutionSousTitre")}</div>
            </div>
          </div>
          {/* Graduée en montants, comme la fiche d'un marché : sans échelle
              écrite, la courbe situe les mois les uns par rapport aux autres
              mais il faut survoler pour savoir de combien. */}
          <CourbeEvolution
            formatValeur={(v) => montantCompact(v)}
            points={fiche.parMois.map((p) => ({
              ...p,
              libelle: new Date(`${p.mois}-01T00:00:00`).toLocaleDateString(locale, { month: "short" }),
            }))}
          />
        </div>
      )}

      {/* Le suivi d'encadrement après les chiffres. Il porte aussi
          l'historique des ventes, qui occupait un bloc dépliable à part : ce
          sont cinq choses à consulter chez la même personne, et les ranger
          dans deux dispositifs différents obligeait à chercher. */}
      {id && (
        <SuiviCommercial
          id={id}
          nom={m.nomComplet}
          ventes={fiche.ventes}
          /* Une ligne corrigée déplace le chiffre d'affaires, la marge, la
             commission et la courbe : c'est toute la fiche qu'il faut relire,
             pas seulement la liste. */
          onVenteModifiee={charger}
        />
      )}
    </>
  );
}
