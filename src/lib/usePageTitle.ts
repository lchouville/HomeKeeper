import { useEffect } from "react";

let firstLoad = true;

// Titre de page unique (RGAA 8.5) et, à chaque changement de page, focus sur le contenu principal
// pour que les lecteurs d'écran et le clavier repartent du bon endroit (HashRouter : pas de rechargement)
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} – HomeKeeper`;
    if (firstLoad) {
      firstLoad = false; // au tout premier chargement, on laisse le focus au début de la page
      return;
    }
    document.getElementById("contenu")?.focus({ preventScroll: true });
  }, [title]);
}
