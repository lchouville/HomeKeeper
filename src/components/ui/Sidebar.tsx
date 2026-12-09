import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { Home, Wallet, Package, ShoppingCart } from "lucide-react";

interface SidebarProps {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
}

export default function Sidebar({ sidebarOpen, setSidebarOpen }: SidebarProps) {
  const location = useLocation();

  // Échap ferme le menu ouvert (mobile)
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSidebarOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sidebarOpen, setSidebarOpen]);

  // children : sous-navigation, dépliée quand on est dans la section
  const nav: {
    name: string;
    path: string;
    icon: typeof Home;
    children?: { name: string; path: string }[];
  }[] = [
    { name: "Dashboard", path: "/", icon: Home },
    {
      name: "Finances",
      path: "/finance",
      icon: Wallet,
      children: [
        { name: "Comptes", path: "/finance" },
        { name: "Enveloppes", path: "/finance/envelopes" },
        { name: "Mouvements", path: "/finance/transactions" },
        { name: "Aide au placement", path: "/finance/placement" },
        { name: "Suivi mensuel", path: "/finance/monthly" },
      ],
    },
    {
      name: "Stock",
      path: "/stocks",
      icon: Package,
      children: [
        { name: "Stock du foyer", path: "/stocks" },
        { name: "Produits", path: "/stocks/products" },
        { name: "Suivi mensuel", path: "/stocks/monthly" },
      ],
    },
    { name: "Courses", path: "/courses", icon: ShoppingCart },
  ];

  return (
    <>
      {/* Overlay */}
      {sidebarOpen && (
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-black/60 z-40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        id="menu-principal"
        className={`
        fixed md:relative
        z-50
        h-full
        w-64
        bg-[var(--bg-800)]
        shadow-xl
        transform transition-[transform,visibility] duration-300
        ${sidebarOpen ? "translate-x-0" : "-translate-x-full invisible md:visible"}
        md:translate-x-0
      `}
      >
        {/* fermé sur mobile : "invisible" le retire aussi de l'ordre de tabulation et des lecteurs d'écran */}
        <nav aria-label="Navigation principale" className="flex flex-col p-4 gap-2 mt-10 md:mt-4">
          {nav.map((item) => {
            const Icon = item.icon;
            const inSection = !!item.children && location.pathname.startsWith(item.path);
            const active = inSection || location.pathname === item.path;

            return (
              <div key={item.path}>
                <Link
                  to={item.path}
                  onClick={() => setSidebarOpen(false)}
                  aria-current={location.pathname === item.path ? "page" : undefined}
                  className={`
                flex items-center gap-3
                p-3 rounded-lg
                transition
                ${
                  active
                    ? "bg-[var(--bg-600)] text-white"
                    : "text-gray-300 hover:bg-[var(--bg-700)]"
                }
              `}
                >
                  <Icon size={20} aria-hidden="true" />
                  {item.name}
                </Link>

                {inSection && (
                  <div className="mt-1 ml-6 flex flex-col gap-1 border-l border-[var(--bg-600)] pl-3">
                    {item.children!.map((c) => (
                      <Link
                        key={c.path}
                        to={c.path}
                        onClick={() => setSidebarOpen(false)}
                        aria-current={location.pathname === c.path ? "page" : undefined}
                        className={`px-3 py-2 rounded-lg text-sm transition ${
                          location.pathname === c.path
                            ? "bg-[var(--bg-900)] border border-[var(--bg-400)] text-white"
                            : "text-gray-300 hover:bg-[var(--bg-700)]"
                        }`}
                      >
                        {c.name}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>
    </>
  );
}