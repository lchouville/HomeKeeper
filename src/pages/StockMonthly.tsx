import { useEffect, useId, useMemo, useRef, useState } from "react";
import { usePageTitle } from "../lib/usePageTitle";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import { getStocks, type StockWithProduct } from "../services/stocksService";
import { getMovements, type StockMovement } from "../services/movementsService";
import { computeStockStats, type ProductStat } from "../lib/stockStats";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const num = (n: number) => (Math.round(n * 100) / 100).toLocaleString("fr-FR");
const qty = (n: number, unit: string) => `${num(n)}${unit ? ` ${unit}` : ""}`; // sans espace en trop quand il n'y a pas d'unité
const errorText = (err: unknown) => (err instanceof Error ? err.message : "Une erreur est survenue");
const TOP = 10;

// Classement : une ligne par produit avec une barre proportionnelle à la valeur du premier
function Ranking<T extends { productId: string }>(props: {
  title: string;
  hint: string;
  rows: T[];
  value: (r: T) => number; // longueur de la barre
  label: (r: T) => string; // nom affiché
  detail: (r: T) => string; // chiffres affichés
  color: string;
  empty: string;
}) {
  const { title, hint, rows, value, label, detail, color, empty } = props;
  const max = Math.max(...rows.map(value), 0) || 1;
  return (
    <section className="bg-[var(--bg-700)] p-4 rounded-lg mb-4 shrink-0" aria-label={title}>
      <h2 className="text-white font-semibold">{title}</h2>
      <p className="text-gray-300 text-xs mb-3">{hint}</p>
      {rows.length === 0 ? (
        <p className="text-gray-300 text-sm">{empty}</p>
      ) : (
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.productId} className="text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-white">
                  {i + 1}. {label(r)}
                </span>
                <span className="text-gray-300">{detail(r)}</span>
              </div>
              <div className="h-2 rounded bg-[var(--bg-900)] overflow-hidden" aria-hidden="true">
                <div className="h-full rounded" style={{ width: `${(value(r) / max) * 100}%`, backgroundColor: color }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function StockMonthly() {
  usePageTitle("Suivi mensuel du stock");
  const uid = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [household, setHousehold] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [stocks, setStocks] = useState<StockWithProduct[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);

  const isCurrent = month.getTime() === new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const shift = (d: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + d, 1));

  useEffect(() => {
    (async () => {
      try {
        const current = await getCurrentUser();
        setUser(current);
        if (!current) return;
        const hs = (await getUserHouseholds(current.id)).flat();
        setHouseholds(hs);
        if (hs.length > 0) setHousehold(hs[0].id);
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, []);

  // les mouvements depuis le début du mois affiché (les mois suivants servent à retrouver le stock d'ouverture)
  const load = async (householdId: string, from: Date) => {
    const mine = ++seq.current;
    setLoading(true);
    setError("");
    try {
      const [s, m] = await Promise.all([getStocks(householdId), getMovements(householdId, from)]);
      if (mine !== seq.current) return; // une demande plus récente a pris le relais
      setStocks(s);
      setMovements(m);
    } catch (err) {
      if (mine === seq.current) setError(errorText(err));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (household) load(household, month);
  }, [household, month]);

  // titre affiché : celui du foyer s'il existe, sinon le nom du catalogue
  const names = useMemo(() => new Map(stocks.map((s) => [s.productId, s.displayName])), [stocks]);
  const stats = useMemo(
    () => computeStockStats(movements, new Map(stocks.map((s) => [s.productId, s.qty_in_stock])), month, new Date()),
    [movements, stocks, month]
  );
  const name = (p: ProductStat) => names.get(p.productId) ?? p.name;
  const unitOf = (p: ProductStat) => stocks.find((s) => s.productId === p.productId)?.unit ?? "";

  const mostBought = [...stats.products].filter((p) => p.purchases > 0).sort((a, b) => b.purchases - a.purchases || b.qtyBought - a.qtyBought).slice(0, TOP);
  const fastest = [...stats.products].filter((p) => p.pctConsumed !== null).sort((a, b) => (b.pctConsumed ?? 0) - (a.pctConsumed ?? 0) || b.used - a.used).slice(0, TOP);
  const priciest = [...stats.products].filter((p) => p.cost > 0).sort((a, b) => b.cost - a.cost).slice(0, TOP);
  const noData = !loading && stats.products.length === 0;

  const monthLabel = month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Suivi mensuel du stock" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-4">Suivi mensuel du stock</h1>

          {error && (
            <p role="alert" className="mb-4 rounded bg-[var(--bg-800)] border border-red-200 p-3 text-red-200">⚠️ {error}</p>
          )}

          <div className="mb-4 flex flex-wrap items-end gap-4">
            <div>
              <label htmlFor={`${uid}-h`} className="text-white block mb-2">Foyer</label>
              <select
                id={`${uid}-h`}
                className="h-11 rounded bg-[var(--bg-700)] text-white px-2"
                value={household}
                onChange={(e) => setHousehold(e.target.value)}
              >
                {households.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => shift(-1)} aria-label="Mois précédent" className="px-3 py-2 rounded bg-[var(--bg-700)] text-white">◀</button>
              <span className="text-white font-semibold w-40 text-center capitalize" aria-live="polite">{monthLabel}</span>
              <button type="button" onClick={() => shift(1)} disabled={isCurrent} aria-label="Mois suivant" className="px-3 py-2 rounded bg-[var(--bg-700)] text-white disabled:opacity-40">▶</button>
            </div>
          </div>

          {loading ? (
            <div role="status" className="text-center py-10 text-gray-300">Chargement…</div>
          ) : noData ? (
            <p className="text-gray-300 text-center py-6">
              Aucun mouvement de stock ce mois-ci. Chaque changement de quantité d'un produit est enregistré (achat,
              utilisation ou correction) et alimente ce suivi.
            </p>
          ) : (
            <>
              <section className="bg-[var(--bg-700)] p-4 rounded-lg mb-4 shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-4" aria-label="Résumé du mois">
                <div>
                  <p className="text-gray-300 text-sm">Dépenses de courses</p>
                  <p className="text-white text-xl font-semibold">{eur(stats.totalCost)}</p>
                </div>
                <div>
                  <p className="text-gray-300 text-sm">Achats</p>
                  <p className="text-white text-xl font-semibold">{stats.purchaseEvents}</p>
                </div>
                <div>
                  <p className="text-gray-300 text-sm">Produits sans prix</p>
                  <p className={`text-xl font-semibold ${stats.productsWithoutPrice > 0 ? "text-yellow-400" : "text-white"}`}>
                    {stats.productsWithoutPrice}
                  </p>
                </div>
                {stats.productsWithoutPrice > 0 && (
                  <p className="sm:col-span-3 text-yellow-400 text-xs">
                    ⚠️ Des achats sans prix ne sont pas valorisés : renseignez le « prix d'une unité » du produit dans la liste du stock.
                  </p>
                )}
              </section>

              <Ranking
                title="Les plus souvent rachetés"
                hint="Nombre d'achats dans le mois."
                rows={mostBought}
                value={(p) => p.purchases}
                label={name}
                detail={(p) => `${p.purchases} achat${p.purchases > 1 ? "s" : ""} · ${qty(p.qtyBought, unitOf(p))}`}
                color="#93c5fd"
                empty="Aucun achat ce mois-ci."
              />
              <Ranking
                title="Ceux qui partent le plus vite"
                hint="Part du stock disponible dans le mois (stock de début + entrées) qui a été utilisée."
                rows={fastest}
                value={(p) => p.pctConsumed ?? 0}
                label={name}
                detail={(p) =>
                  `${Math.round((p.pctConsumed ?? 0) * 100)} % utilisé (${qty(p.used, unitOf(p))})` +
                  (p.daysLeft !== null ? ` · reste ≈ ${Math.round(p.daysLeft)} j` : "")
                }
                color="#fdba74"
                empty="Aucune utilisation ce mois-ci."
              />
              <Ranking
                title="Ce qui coûte le plus cher"
                hint="Achats valorisés au prix en vigueur au moment de l'achat."
                rows={priciest}
                value={(p) => p.cost}
                label={name}
                detail={(p) => `${eur(p.cost)}${stats.totalCost > 0 ? ` · ${Math.round((p.cost / stats.totalCost) * 100)} %` : ""}`}
                color="#86efac"
                empty="Aucun achat valorisé ce mois-ci."
              />
            </>
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default StockMonthly;
