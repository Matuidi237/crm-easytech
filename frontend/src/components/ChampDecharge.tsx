import { useEffect, useRef, useState } from "react";
import {
  Decharge,
  EXTENSIONS_DECHARGE,
  TAILLE_MAX_DECHARGE,
  TYPES_DECHARGE_ACCEPTES,
  fetchDecharges,
  supprimerDecharge,
  telechargerDecharge,
} from "../api";
import { useAuth } from "../AuthContext";
import { useLangue } from "../i18n";
import { IconAlert, IconCheck, IconDownload, IconTrash } from "./Icons";

/**
 * Le dépôt d'une décharge dans le formulaire client.
 *
 * La décharge atteste qu'une offre de services a été remise au prospect. Le
 * champ est en vue dans le formulaire et non replié sous « plus de détails » :
 * joindre la preuve au moment où l'on saisit la fiche est le seul moment où
 * le commercial l'a encore sous la main.
 *
 * Il n'est jamais obligatoire. Certains clients imposent un circuit d'accusé
 * de réception et mettront des semaines, d'autres signent sur place ; bloquer
 * l'enregistrement sur une pièce qui n'existe pas encore ferait perdre la
 * fiche plutôt que gagner la preuve.
 *
 * À la création, le fichier ne part pas tout de suite : il n'y a pas encore de
 * client à qui le rattacher. Le formulaire le garde et le dépose une fois la
 * fiche créée.
 */

export type DechargeEnAttente = { fichier: File; objet: string; deposeeLe: string } | null;

function poids(octets: number, nombre: (n: number) => string): string {
  return octets >= 1024 * 1024
    ? `${nombre(Math.round((octets / (1024 * 1024)) * 10) / 10)} Mo`
    : `${nombre(Math.ceil(octets / 1024))} Ko`;
}

export default function ChampDecharge({
  clientId,
  surChoix,
}: {
  /** Nul en création : il n'y a pas encore de fiche à qui rattacher la pièce. */
  clientId: string | null;
  surChoix: (d: DechargeEnAttente) => void;
}) {
  const { t, nombre, date } = useLangue();
  const { peut } = useAuth();

  const champFichier = useRef<HTMLInputElement>(null);
  const [fichier, setFichier] = useState<File | null>(null);
  const [objet, setObjet] = useState("");
  const [deposeeLe, setDeposeeLe] = useState(() => new Date().toISOString().slice(0, 10));
  const [refus, setRefus] = useState<string | null>(null);
  const [existantes, setExistantes] = useState<Decharge[]>([]);

  useEffect(() => {
    if (!clientId) return;
    fetchDecharges(clientId).then(setExistantes).catch(() => setExistantes([]));
  }, [clientId]);

  useEffect(() => {
    surChoix(fichier ? { fichier, objet, deposeeLe } : null);
    // surChoix change à chaque rendu du parent : le suivre relancerait sans fin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fichier, objet, deposeeLe]);

  function choisir(f: File | null) {
    setRefus(null);
    if (!f) return setFichier(null);

    /* Vérifié ici avant l'envoi : laisser partir deux mégaoctets pour les voir
       refusés fait attendre pour rien sur une connexion de terrain. Le serveur
       revérifie, c'est lui qui tranche. */
    if (f.size > TAILLE_MAX_DECHARGE) {
      setFichier(null);
      return setRefus(t("dech.refusTaille", { poids: poids(f.size, nombre) }));
    }
    /* Un HEIC d'iPhone arrive parfois avec un type vide : l'extension tranche
       alors, plutot que de refuser une photo parfaitement valable. */
    const parExtension = EXTENSIONS_DECHARGE.split(",").some((e) =>
      f.name.toLowerCase().endsWith(e)
    );
    if (!TYPES_DECHARGE_ACCEPTES.includes(f.type) && !parExtension) {
      setFichier(null);
      return setRefus(t("dech.refusType"));
    }
    setFichier(f);
  }

  async function telecharger(d: Decharge) {
    try {
      await telechargerDecharge(d);
    } catch (e) {
      setRefus((e as Error).message);
    }
  }

  async function retirer(d: Decharge) {
    try {
      await supprimerDecharge(d.id);
      setExistantes((l) => l.filter((x) => x.id !== d.id));
    } catch (e) {
      setRefus((e as Error).message);
    }
  }

  return (
    <div className="decharge-bloc">
      <div className="decharge-tete">
        <span className="decharge-titre">{t("dech.titre")}</span>
        <span className="decharge-option">{t("dech.facultatif")}</span>
      </div>
      <p className="decharge-aide">{t("dech.aide")}</p>

      {existantes.length > 0 && (
        <ul className="decharge-liste">
          {existantes.map((d) => (
            <li key={d.id}>
              <IconCheck size={14} className="decharge-ok" />
              <div className="decharge-ligne">
                <button type="button" className="decharge-nom" onClick={() => telecharger(d)}>
                  {d.objet || d.nomFichier}
                </button>
                <span className="decharge-meta">
                  {t("dech.deposeeLe", { date: date(d.deposeeLe) })}
                  {d.deposeParNom ? ` · ${d.deposeParNom}` : ""} · {poids(d.taille, nombre)}
                </span>
              </div>
              <button
                type="button"
                className="icone-action"
                onClick={() => telecharger(d)}
                title={t("dech.telecharger")}
              >
                <IconDownload size={14} />
              </button>
              {/* Une décharge est une preuve : la force de vente n'en retire
                  aucune, le droit suit celui de supprimer une fiche. */}
              {peut("clients.supprimer") && (
                <button
                  type="button"
                  className="icone-action icone-danger"
                  onClick={() => retirer(d)}
                  title={t("commun.supprimer")}
                >
                  <IconTrash size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {refus && (
        <div className="alert alert-error decharge-refus">
          <IconAlert size={15} /> {refus}
        </div>
      )}

      {fichier ? (
        <div className="decharge-choisi">
          <div className="decharge-ligne">
            <span className="decharge-nom">{fichier.name}</span>
            <span className="decharge-meta">{poids(fichier.size, nombre)}</span>
          </div>
          <button
            type="button"
            className="link-action"
            onClick={() => {
              setFichier(null);
              if (champFichier.current) champFichier.current.value = "";
            }}
          >
            {t("dech.retirer")}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="decharge-depot"
          onClick={() => champFichier.current?.click()}
        >
          <IconDownload size={16} />
          <span>{existantes.length > 0 ? t("dech.ajouterUneAutre") : t("dech.choisir")}</span>
          <span className="decharge-limite">{t("dech.limite")}</span>
        </button>
      )}

      <input
        ref={champFichier}
        type="file"
        accept={EXTENSIONS_DECHARGE}
        className="decharge-input"
        onChange={(e) => choisir(e.target.files?.[0] ?? null)}
      />

      {fichier && (
        <div className="form-grid">
          <div className="field">
            <label htmlFor="dech-objet">{t("dech.objet")}</label>
            <input
              id="dech-objet"
              value={objet}
              onChange={(e) => setObjet(e.target.value)}
              placeholder={t("dech.objetExemple")}
              maxLength={150}
            />
          </div>
          <div className="field">
            {/* La date du dépôt réel, pas celle du téléversement : une
                décharge signée lundi peut être scannée le vendredi. */}
            <label htmlFor="dech-date">{t("dech.date")}</label>
            <input
              id="dech-date"
              type="date"
              value={deposeeLe}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setDeposeeLe(e.target.value)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
