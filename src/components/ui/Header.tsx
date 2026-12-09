import { Link, useNavigate } from "react-router-dom";
import { logout } from "../../services/authService";
import { LogOut, Menu, User, X } from "lucide-react";

type HeaderProps = {
  page?: string;
  user?: {
    pseudo: string;
    role: "user" | "admin";
  } | null;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
};

export function Header({ page, user, sidebarOpen, setSidebarOpen }: HeaderProps) {
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <header className="bg-[var(--bg-700)] border-b border-[var(--bg-600)]">
      {/* Lien d'évitement (RGAA 12.7) : premier élément focusable de la page. Un bouton plutôt qu'un lien #ancre,
          car l'URL (HashRouter) sert au routage. */}
      <button
        type="button"
        onClick={() => document.getElementById("contenu")?.focus()}
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[70] focus:rounded focus:bg-white focus:px-4 focus:py-2 focus:text-black"
      >
        Aller au contenu
      </button>

      <div className="max-w-screen-xl mx-auto flex items-center justify-between gap-2 px-4 py-3">
        {/* Menu (mobile) */}
        <button
          type="button"
          className="md:hidden inline-flex min-h-11 min-w-11 items-center justify-center text-white z-[60] -ml-2"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={sidebarOpen ? "Fermer le menu" : "Ouvrir le menu"}
          aria-expanded={sidebarOpen}
          aria-controls="menu-principal"
        >
          {sidebarOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>

        {/* Logo + page */}
        <div className="flex flex-col min-w-0">
          <Link to="/" className="flex items-center gap-2 text-xl md:text-2xl font-bold text-white">
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-8 w-8" />
            HomeKeeper
          </Link>

          {page && <span className="text-xs md:text-sm text-slate-200">{page}</span>}
        </div>

        {/* Utilisateur : le texte reste lu par les lecteurs d'écran quand il est masqué à l'écran (mobile) */}
        <div className="flex items-center gap-3">
          {user && (
            <Link to="/profile" className="flex min-h-11 min-w-11 items-center justify-center gap-2 text-white hover:text-blue-200 transition p-2">
              <User size={18} aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{user.pseudo}</span>
            </Link>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="flex min-h-11 min-w-11 items-center justify-center gap-2 text-white hover:text-white transition p-2"
          >
            <LogOut size={18} aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Déconnexion</span>
          </button>
        </div>
      </div>
    </header>
  );
}
