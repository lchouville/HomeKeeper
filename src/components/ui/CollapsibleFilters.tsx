import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

type Props = {
  title?: string;
  activeCount?: number; // nombre de filtres actifs, rappelé quand la zone est repliée
  children: ReactNode;
};

// Zone de recherche et de filtres : repliable sur mobile (repliée par défaut pour laisser la place à la liste),
// toujours déployée à partir de md. Le bouton annonce son état aux lecteurs d'écran (aria-expanded).
export default function CollapsibleFilters({ title = "Recherche et filtres", activeCount = 0, children }: Props) {
  const panelId = useId();
  const [open, setOpen] = useState(false);

  return (
    <section aria-label={title} className="mb-4 bg-[var(--bg-700)] rounded-lg">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={panelId}
        className="md:hidden flex w-full items-center justify-between gap-2 p-4 text-left text-white"
      >
        <span>
          <span aria-hidden="true">🔎 </span>
          {title}
          {activeCount > 0 && (
            <span className="ml-2 rounded-full bg-blue-600 px-2 py-0.5 text-xs">
              {activeCount} actif{activeCount > 1 ? "s" : ""}
            </span>
          )}
        </span>
        <ChevronDown aria-hidden="true" size={18} className={open ? "rotate-180" : ""} />
      </button>
      <div id={panelId} className={`${open ? "block" : "hidden"} md:block px-4 pb-4 md:pt-4`}>
        {children}
      </div>
    </section>
  );
}
