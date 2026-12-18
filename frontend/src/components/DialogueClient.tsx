import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  CHAMPS_CONTACT,
  Client,
  ENTREE_EN_VIGUEUR_CONTACT,
  ErreurDoublon,
  Facets,
  createClient,
  deposerDecharge,
  updateClient,
} from "../api";
import ChampDecharge, { type DechargeEnAttente } from "./ChampDecharge";
import { useLangue } from "../i18n";
import { useAuth } from "../AuthContext";
import ListeDeroulante from "./ListeDeroulante";
import { IconAlert, IconChevronDown, IconClose } from "./Icons";

const VIDE = {
  nom: "",
  pays: "",
  ville: "",
  secteurActivite: "",
  nomContactInterne: "",
  emailContact: "",
  telephone: "",
  siteWeb: "",
  adressePhysique: "",
  notes: "",
};

/**
 * Création et modification d'une fiche client.
 *
 * Le formulaire est découpé en deux : ce qu'on sait toujours au moment de
 * créer la fiche, et le reste. Les dix champs présentés à plat donnaient un
 * mur où rien ne se détachait, alors qu'un seul est obligatoire ; la
 * deuxième moitié se replie donc, et s'ouvre d'elle-même en modification,
 * quand elle est déjà remplie.
 *
 * Les listes de pays, villes et secteurs sont dessinées par l'application et
 * non par le système : les listes natives s'ouvrent en noir sur un poste
 * réglé en thème sombre, au milieu d'une interface claire.
 */
export default function DialogueClient({
  facets,
  client,
  onFermer,
  onEnregistre,
}: {
  /** Valeurs déjà présentes en base, proposées pour éviter les variantes. */
  facets: Facets;
  /** Renseigné, le dialogue modifie la fiche au lieu d'en créer une. */
  client?: Client | null;
  onFermer: () => void;
  onEnregistre: (client: Client, creation: boolean) => void;
}) {
  const { t } = useLangue();
  const { peut, utilisateur } = useAuth();
  const modification = !!client;

  /* Un commercial vend dans son pays : il ne le choisit donc pas, il le lit.
     Le serveur l'impose de toute façon à l'enregistrement ; le verrou ici
     évite seulement qu'il saisisse autre chose et croie l'avoir obtenu.
     En modification, le champ reste tel qu'il est : une fiche ancienne peut
     porter un autre pays, et le réécrire en silence à la première retouche
     déplacerait un client d'un marché à l'autre. */
  const paysImpose =
    !modification && !peut("clients.voirTous") && utilisateur?.pays ? utilisateur.pays : null;

  const [form, setForm] = useState(() =>
    client
      ? {
          nom: client.nom ?? "",
          pays: client.pays ?? "",
          ville: client.ville ?? "",
          secteurActivite: client.secteurActivite ?? "",
          nomContactInterne: client.nomContactInterne ?? "",
          emailContact: client.emailContact ?? "",
          telephone: client.telephone ?? "",
          siteWeb: client.siteWeb ?? "",
          adressePhysique: client.adressePhysique ?? "",
          notes: client.notes ?? "",
        }
      : /* Le pays du commercial est posé d'entrée : il n'a pas à le saisir,
           et un champ vide puis verrouillé se lirait comme une panne. */
        { ...VIDE, pays: paysImpose ?? "" }
  );
  /* Déplié d'emblée en modification : replier des champs déjà renseignés les
     cacherait à qui vient précisément les corriger. */
  const [details, setDetails] = useState(
    modification &&
      !!(client?.siteWeb || client?.adressePhysique || client?.notes)
  );
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [doublon, setDoublon] = useState<NonNullable<ErreurDoublon["doublon"]> | null>(null);
  /* A la creation, la piece attend que la fiche existe : elle n'a personne a
     qui se rattacher avant. */
  const [decharge, setDecharge] = useState<DechargeEnAttente>(null);

  useEffect(() => {
    function auClavier(e: KeyboardEvent) {
      if (e.key === "Escape") onFermer();
    }
    document.addEventListener("keydown", auClavier);
    return () => document.removeEventListener("keydown", auClavier);
  }, [onFermer]);

  const champ = (cle: keyof typeof VIDE, valeur: string) => setForm((f) => ({ ...f, [cle]: valeur }));

  /* Le contact dans l'entreprise devient obligatoire a cette date. L'ecran
     l'annonce avant, pour que l'habitude soit prise quand la regle mordra ;
     c'est la route qui la fait respecter, l'ecran ne protege rien. */
  const exigible = new Date() >= ENTREE_EN_VIGUEUR_CONTACT;
  const manqueContact =
    exigible && !modification ? CHAMPS_CONTACT.filter((c) => !form[c].trim()) : [];

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setDoublon(null);

    /* Designer les champs manquants un par un : « renseignez le contact »
       laisse chercher lequel des trois. La route refuse de toute facon, mais
       un aller-retour pour l'apprendre serait de trop. */
    if (manqueContact.length) {
      setErreur(
        t("clients.contactManquant", {
          champs: manqueContact.map((c) => t(`clients.contactNom.${c}` as never)).join(", "),
        })
      );
      return;
    }

    setEnvoi(true);
    try {
      const enregistre = modification ? await updateClient(client!.id, form) : await createClient(form);

      /* La fiche d'abord, la piece ensuite. Si le depot echoue, la fiche est
         deja sauvee et le commercial en est averti sans rien reperdre : le
         contraire lui ferait ressaisir tout le formulaire pour un scan trop
         lourd. */
      if (decharge) {
        try {
          await deposerDecharge(enregistre.id, decharge.fichier, {
            objet: decharge.objet,
            deposeeLe: decharge.deposeeLe,
          });
        } catch (e) {
          setErreur(t("dech.echecApresEnregistrement", { motif: (e as Error).message }));
          setEnvoi(false);
          onEnregistre(enregistre, !modification);
          return;
        }
      }

      onEnregistre(enregistre, !modification);
    } catch (err) {
      /* Le doublon n'est pas une erreur de saisie mais un fait à constater :
         il mérite son propre encart, avec le nom trouvé et, si la fiche est
         visible, le moyen d'y aller. */
      const d = (err as ErreurDoublon).doublon;
      if (d) setDoublon(d);
      else setErreur((err as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onFermer}>
      <form className="modal modal-forme" onClick={(e) => e.stopPropagation()} onSubmit={envoyer}>
        <header className="modal-forme-tete">
          <div>
            <h3>{modification ? t("clients.modifierTitre") : t("clients.nouveauTitre")}</h3>
            <p className="modal-sub">
              {modification
                ? t("clients.modifierSousTitre")
                : exigible
                  ? t("clients.nouveauSousTitreApres")
                  : t("clients.nouveauSousTitre")}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onFermer} aria-label={t("commun.annuler")}>
            <IconClose size={18} />
          </button>
        </header>

        <div className="modal-forme-corps">
          {erreur && (
            <div className="alert alert-error">
              <IconAlert />
              {erreur}
            </div>
          )}

          {doublon && (
            <div className="alert alert-warn">
              <IconAlert />
              <div>
                <strong>{t("clients.doublonTitre")}</strong>
                <div style={{ marginTop: 3 }}>
                  {doublon.nomExistant}
                  {" · "}
                  {doublon.id ? t("clients.doublonChezVous") : t("clients.doublonAilleurs")}
                </div>
                {doublon.id && (
                  <Link
                    to={`/clients?recherche=${encodeURIComponent(doublon.nomExistant)}`}
                    className="link-action"
                  >
                    {t("clients.doublonVoir")}
                  </Link>
                )}
              </div>
            </div>
          )}

          {/* L'essentiel : le nom, puis ce qui alimente les ventilations. */}
          <div className="field field-vedette">
            <label htmlFor="nc-nom">{t("clients.colClient")}</label>
            <input
              id="nc-nom"
              value={form.nom}
              onChange={(e) => champ("nom", e.target.value)}
              placeholder={t("clients.nouveauNomPlaceholder")}
              autoFocus
              required
            />
            <div className="field-hint">
              {exigible ? t("clients.nomAideApres") : t("clients.nomAide")}
            </div>
          </div>

          <div className="form-grid form-grid-trois">
            <div className="field">
              <label htmlFor="nc-pays">{t("clients.filtrePays")}</label>
              {paysImpose ? (
                <>
                  <input id="nc-pays" value={paysImpose} readOnly disabled />
                  <div className="field-hint">{t("clients.paysImpose")}</div>
                </>
              ) : (
                <ListeDeroulante
                  id="nc-pays"
                  valeur={form.pays}
                  options={facets.pays}
                  onChange={(v) => champ("pays", v)}
                  placeholder={t("clients.paysPlaceholder")}
                  libre
                />
              )}
            </div>
            <div className="field">
              <label htmlFor="nc-ville">{t("clients.filtreVille")}</label>
              <ListeDeroulante
                id="nc-ville"
                valeur={form.ville}
                options={facets.villes}
                onChange={(v) => champ("ville", v)}
                placeholder={t("clients.villePlaceholder")}
                libre
              />
            </div>
            <div className="field">
              <label htmlFor="nc-secteur">{t("clients.filtreSecteur")}</label>
              <ListeDeroulante
                id="nc-secteur"
                valeur={form.secteurActivite}
                options={facets.secteurs}
                onChange={(v) => champ("secteurActivite", v)}
                placeholder={t("clients.secteurPlaceholder")}
                libre
              />
            </div>
          </div>

          {/* Le contact dans l'entreprise, groupe et nomme.
              Le nom de la personne vivait sous « plus de details », a cote du
              site web et des notes : replie, il n'etait presque jamais rempli,
              et la base s'est garnie d'entreprises que personne ne savait
              appeler. Les trois valeurs tiennent desormais ensemble, sous un
              intitule qui dit de qui il s'agit. */}
          <fieldset className="bloc-contact">
            <legend>
              {t("clients.contactTitre")}
              {exigible && <span className="requis-marque">{t("clients.contactRequisCourt")}</span>}
            </legend>
            <p className="bloc-contact-aide">
              {exigible ? t("clients.contactAide") : t("clients.contactAideAvant")}
            </p>

            <div className="field">
              <label htmlFor="nc-contact">
                {t("clients.nouveauContact")}
                {exigible && <span className="requis-etoile"> *</span>}
              </label>
              <input
                id="nc-contact"
                value={form.nomContactInterne}
                onChange={(e) => champ("nomContactInterne", e.target.value)}
                placeholder={t("clients.contactNomPlaceholder")}
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="nc-email">
                  {t("clients.contactEmail")}
                  {exigible && <span className="requis-etoile"> *</span>}
                </label>
                <input
                  id="nc-email"
                  type="email"
                  value={form.emailContact}
                  onChange={(e) => champ("emailContact", e.target.value)}
                  placeholder="j.mbarga@entreprise.cm"
                />
              </div>
              <div className="field">
                <label htmlFor="nc-tel">
                  {t("clients.contactTelephone")}
                  {exigible && <span className="requis-etoile"> *</span>}
                </label>
                <input
                  id="nc-tel"
                  value={form.telephone}
                  onChange={(e) => champ("telephone", e.target.value)}
                  placeholder="+237 6 00 00 00 00"
                />
              </div>
            </div>
          </fieldset>

          {/* En vue, et avant le repli : la décharge se joint au moment où on
              la tient encore. Placée après le bouton « plus de détails »,
              elle se lisait comme l'un de ces détails. */}
          <ChampDecharge clientId={modification ? client!.id : null} surChoix={setDecharge} />

          {/* Le reste se replie : un seul champ est obligatoire, et dix
              présentés à plat donnaient un mur où rien ne se détachait. */}
          <button
            type="button"
            className={`modal-replier${details ? " ouvert" : ""}`}
            onClick={() => setDetails((d) => !d)}
            aria-expanded={details}
          >
            <IconChevronDown size={15} />
            {details ? t("clients.moinsDeDetails") : t("clients.plusDeDetails")}
          </button>

          {details && (
            <div className="modal-details">
              <div className="field">
                <label htmlFor="nc-site">{t("clients.nouveauSite")}</label>
                <input
                  id="nc-site"
                  value={form.siteWeb}
                  onChange={(e) => champ("siteWeb", e.target.value)}
                  placeholder="https://"
                />
              </div>

              <div className="field">
                <label htmlFor="nc-adresse">{t("clients.nouveauAdresse")}</label>
                <input
                  id="nc-adresse"
                  value={form.adressePhysique}
                  onChange={(e) => champ("adressePhysique", e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="nc-notes">{t("clients.nouveauNotes")}</label>
                <textarea
                  id="nc-notes"
                  rows={3}
                  value={form.notes}
                  onChange={(e) => champ("notes", e.target.value)}
                  placeholder={t("clients.nouveauNotesPlaceholder")}
                />
              </div>
            </div>
          )}
        </div>

        <footer className="modal-forme-pied">
          <button type="button" className="btn btn-ghost" onClick={onFermer}>
            {t("commun.annuler")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={envoi || !form.nom.trim()}>
            {envoi
              ? t("clients.nouveauEnCours")
              : modification
                ? t("commun.enregistrer")
                : t("clients.nouveauValider")}
          </button>
        </footer>
      </form>
    </div>
  );
}
