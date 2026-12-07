import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { useT } from "../i18n";
import SelecteurLangue from "../components/SelecteurLangue";
import { IconAlert, IconEye, IconEyeOff, IconKey, IconUserCircle } from "../components/Icons";

/**
 * Connexion.
 *
 * Deux moitiés : la photo porte l'identité, la carte porte le travail. Le
 * logo est posé sur la photo et non dans la carte, qui n'a plus alors qu'une
 * seule chose à dire.
 *
 * Pas de création de compte ni de connexion par un tiers : c'est un outil
 * interne, les comptes sont ouverts par un administrateur. Proposer
 * « S'inscrire » sur un ERP envoie les gens dans un mur.
 */
export default function LoginPage() {
  const t = useT();
  const [identifiant, setIdentifiant] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(identifiant, motDePasse);
      navigate("/", { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-shell">
      <aside className="login-visuel">
        <img src="/brand/easytech-logo-blanc.png" alt="EasyTech Group" className="lv-logo" />
        <div className="lv-texte">
          <h2>{t("login.accroche")}</h2>
          <p>{t("login.pitch")}</p>
        </div>
      </aside>

      <main className="login-main">
        {/* La langue se choisit avant même de se connecter : c'est le premier
            écran, et rien n'oblige à passer par le français pour y accéder. */}
        <div className="login-lang">
          <SelecteurLangue />
        </div>

        <form className="login-carte" onSubmit={handleSubmit}>
          <h1>{t("login.titre")}</h1>
          <p className="lc-sub">{t("login.sousTitre")}</p>

          {error && (
            <div className="alert alert-error" style={{ marginBottom: 18 }}>
              <IconAlert />
              {error}
            </div>
          )}

          <div className="field">
            <label htmlFor="identifiant">{t("login.identifiant")}</label>
            <div className="lc-champ">
              <IconUserCircle size={17} />
              <input
                id="identifiant"
                type="text"
                autoFocus
                autoComplete="username"
                placeholder={t("login.identifiantPlaceholder")}
                value={identifiant}
                onChange={(e) => setIdentifiant(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="motDePasse">{t("login.motDePasse")}</label>
            <div className="lc-champ">
              <IconKey size={17} />
              <input
                id="motDePasse"
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                placeholder={t("login.motDePassePlaceholder")}
                value={motDePasse}
                onChange={(e) => setMotDePasse(e.target.value)}
              />
              {/* Afficher le mot de passe evite la troisième tentative ratée
                  sur un clavier dont on ne voit pas ce qu'il envoie. */}
              <button
                type="button"
                className="lc-oeil"
                onClick={() => setVisible((v) => !v)}
                aria-label={t(visible ? "login.masquer" : "login.afficher")}
                title={t(visible ? "login.masquer" : "login.afficher")}
              >
                {visible ? <IconEyeOff size={17} /> : <IconEye size={17} />}
              </button>
            </div>
          </div>

          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? t("login.connexion") : t("login.seConnecter")}
          </button>

          <p className="lc-help">{t("login.aide")}</p>
        </form>
      </main>
    </div>
  );
}
