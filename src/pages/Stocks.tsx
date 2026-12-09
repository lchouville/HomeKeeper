import { useEffect, useState, useMemo, useRef, useId } from "react";
import { Link } from "react-router-dom";
import { usePageTitle } from "../lib/usePageTitle";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import CollapsibleFilters from "../components/ui/CollapsibleFilters";
import AddStockForm from "../components/stock/AddStockForm";
import MovementKindChoice from "../components/stock/MovementKindChoice";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import {
  updateStock,
  deleteStock,
  getStocks,
  type Stock,
  type StockWithProduct,
} from "../services/stocksService";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type StockStatus = "overstock" | "in_stock" | "soon_to_buy" | "urgent_to_buy";

// Stock avec les données du produit associé (jointure faite par getStocks)
type EnrichedStock = StockWithProduct;

// Message lisible pour l'utilisateur à partir d'une erreur des services
const errorText = (err: unknown) => (err instanceof Error ? err.message : "Une erreur est survenue");

// ---------------------------------------------------------------------------
// Helpers statut
// ---------------------------------------------------------------------------

const getStockStatus = (stock: Stock): StockStatus => {
  if (stock.qty_needed <= 0) return stock.qty_in_stock > 0 ? "in_stock" : "urgent_to_buy"; // pas de seuil défini
  if (stock.qty_in_stock >= stock.qty_needed * 2) return "overstock";
  if (stock.qty_in_stock >= stock.qty_needed) return "in_stock";
  if (stock.qty_in_stock > 0) return "soon_to_buy";
  return "urgent_to_buy";
};

const STATUS_META: Record<StockStatus, { label: string; bg: string }> = {
  overstock:     { label: "Sur stock",           bg: "bg-green-700"  },
  in_stock:      { label: "En stock",             bg: "bg-blue-600"   },
  soon_to_buy:   { label: "À bientôt racheter",   bg: "bg-yellow-700" },
  urgent_to_buy: { label: "À racheter urgent",    bg: "bg-red-700"    },
};

// ---------------------------------------------------------------------------
// Composant principal
// ---------------------------------------------------------------------------

function Stocks() {
  usePageTitle("Stocks");
  const uid = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [selectedHousehold, setSelectedHousehold] = useState<string>("");

  // Stocks enrichis (stock + données produit fusionnées)
  const [enrichedStocks, setEnrichedStocks] = useState<EnrichedStock[]>([]);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(""); // confirmation (ex. code-barres rattaché)
  const loadSeq = useRef(0); // ignore la réponse d'un foyer si l'utilisateur en a déjà changé

  // --- Édition inline ---
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editStock, setEditStock] = useState<EnrichedStock | null>(null);
  const [editName, setEditName] = useState(""); // titre du produit dans ce foyer
  const [editPrice, setEditPrice] = useState(""); // prix d'une unité de stock
  const [editOriginalQty, setEditOriginalQty] = useState(0);
  const [editKind, setEditKind] = useState<"counted" | "other">("counted"); // l'écart de quantité est-il un vrai mouvement ?

  // --- Ajout (assistant AddStockForm) ---
  const [showAddForm, setShowAddForm] = useState(false);

  // --- Filtres & tri ---
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<StockStatus | "all">("all");
  const [sortBy, setSortBy] = useState<"productName" | "qty_in_stock" | "last_updated">("productName");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");

  // --- Pagination ---
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  // ---------------------------------------------------------------------------
  // Chargement foyer
  // ---------------------------------------------------------------------------

  const loadStocks = async (householdId: string) => {
    if (!householdId) return;
    const seq = ++loadSeq.current;
    setLoading(true);
    setError("");
    setSelectedHousehold(householdId);
    setCurrentPage(1);

    try {
      const stocks = await getStocks(householdId);
      if (seq === loadSeq.current) setEnrichedStocks(stocks);
    } catch (err) {
      if (seq === loadSeq.current) setError(errorText(err));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Ajout : l'assistant enregistre, la page ferme l'assistant et recharge la liste
  // ---------------------------------------------------------------------------

  const handleAdded = async (message?: string) => {
    setShowAddForm(false);
    setError("");
    setNotice(message ?? "");
    await loadStocks(selectedHousehold);
  };

  // ---------------------------------------------------------------------------
  // Édition inline
  // ---------------------------------------------------------------------------

  const getStockKey = (s: Stock) => `${s.householdId}-${s.productId}`;

  const startEditing = (s: EnrichedStock) => {
    setEditingKey(getStockKey(s));
    setEditStock({ ...s });
    setEditName(s.displayName);
    setEditPrice(s.unitPrice === null ? "" : String(s.unitPrice));
    setEditOriginalQty(s.qty_in_stock);
    setEditKind("counted");
  };

  const saveEditing = async () => {
    if (!editStock) return;
    if (editStock.qty_in_stock < 0 || editStock.qty_needed < 0) {
      return setError("Les quantités ne peuvent pas être négatives.");
    }
    if (editPrice !== "" && Number(editPrice) < 0) return setError("Le prix ne peut pas être négatif.");
    setError("");
    // titre propre au foyer : vide, ou identique au nom du catalogue = pas de titre personnalisé
    const custom = editName.trim();
    try {
      await updateStock({
        ...editStock,
        customName: custom && custom !== editStock.productName ? custom : null,
        unitPrice: editPrice === "" ? null : Number(editPrice),
        correction: editKind === "other", // « correction » : l'écart ne compte ni comme achat ni comme utilisation
      });
      await loadStocks(selectedHousehold);
      setEditingKey(null);
      setEditStock(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const cancelEditing = () => {
    setEditingKey(null);
    setEditStock(null);
  };

  const handleDeleteStock = async (s: EnrichedStock) => {
    if (!confirm(`Supprimer "${s.displayName}" du stock ?`)) return;
    setError("");
    try {
      await deleteStock(s);
      await loadStocks(selectedHousehold);
    } catch (err) {
      setError(errorText(err));
    }
  };

  // ---------------------------------------------------------------------------
  // Filtres & tri
  // ---------------------------------------------------------------------------

  const filteredStocks = useMemo(() => {
    let result = [...enrichedStocks];

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (s) =>
          s.displayName.toLowerCase().includes(term) ||
          s.productName.toLowerCase().includes(term) ||
          s.eans.some((e) => e.includes(term))
      );
    }

    if (statusFilter !== "all") {
      result = result.filter((s) => getStockStatus(s) === statusFilter);
    }

    result.sort((a, b) => {
      let va: string | number, vb: string | number;
      if (sortBy === "productName") {
        va = a.displayName.toLowerCase();
        vb = b.displayName.toLowerCase();
      } else if (sortBy === "qty_in_stock") {
        va = a.qty_in_stock;
        vb = b.qty_in_stock;
      } else {
        va = new Date(a.last_updated).getTime();
        vb = new Date(b.last_updated).getTime();
      }
      if (va < vb) return sortOrder === "asc" ? -1 : 1;
      if (va > vb) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });

    return result;
  }, [enrichedStocks, searchTerm, statusFilter, sortBy, sortOrder]);

  const totalPages = Math.ceil(filteredStocks.length / ITEMS_PER_PAGE);
  const paginatedStocks = filteredStocks.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------

  useEffect(() => {
    (async () => {
      try {
        const currentUser = await getCurrentUser();
        setUser(currentUser);
        if (!currentUser) return;

        const userHouseholds = (await getUserHouseholds(currentUser.id)).flat();
        setHouseholds(userHouseholds);

        if (userHouseholds.length > 0) {
          loadStocks(userHouseholds[0].id);
        }
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, []);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Stocks" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-4">Gestion des Stocks</h1>

          {error && (
            <p role="alert" className="mb-4 rounded bg-[var(--bg-800)] border border-red-200 p-3 text-red-200">
              ⚠️ {error}
            </p>
          )}
          {notice && (
            <p role="status" className="mb-4 rounded bg-[var(--bg-800)] border border-green-400 p-3 text-green-400">
              ✅ {notice}
            </p>
          )}

          {/* Sélecteur de foyer */}
          <div className="mb-4">
            <label className="text-white block mb-2" htmlFor={`${uid}-1`}>Sélectionnez un foyer :</label>
            <select id={`${uid}-1`}
              className="rounded bg-[var(--bg-700)] text-white p-2 w-full max-w-xs"
              value={selectedHousehold}
              onChange={(e) => loadStocks(e.target.value)}
            >
              <option value="">— Choisir un foyer —</option>
              {households.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>

          {/* Recherche et filtres : repliable sur mobile */}
          <CollapsibleFilters activeCount={[searchTerm, statusFilter !== "all"].filter(Boolean).length}>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className="text-white block mb-1" htmlFor={`${uid}-2`}>Rechercher</label>
                <input id={`${uid}-2`}
                  type="text"
                  placeholder="Nom ou EAN..."
                  value={searchTerm}
                  onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                  className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                />
              </div>
              <div>
                <label className="text-white block mb-1" htmlFor={`${uid}-3`}>Statut</label>
                <select id={`${uid}-3`}
                  value={statusFilter}
                  onChange={(e) => { setStatusFilter(e.target.value as StockStatus | "all"); setCurrentPage(1); }}
                  className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                >
                  <option value="all">Tous les statuts</option>
                  {Object.entries(STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-white block mb-1" htmlFor={`${uid}-4`}>Trier par</label>
                <select id={`${uid}-4`}
                  value={sortBy}
                  onChange={(e) => { setSortBy(e.target.value as typeof sortBy); setCurrentPage(1); }}
                  className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                >
                  <option value="productName">Nom du produit</option>
                  <option value="qty_in_stock">Quantité en stock</option>
                  <option value="last_updated">Date de mise à jour</option>
                </select>
              </div>
              <div>
                <label className="text-white block mb-1" htmlFor={`${uid}-5`}>Ordre</label>
                <select id={`${uid}-5`}
                  value={sortOrder}
                  onChange={(e) => { setSortOrder(e.target.value as "asc" | "desc"); setCurrentPage(1); }}
                  className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                >
                  <option value="asc">Croissant</option>
                  <option value="desc">Décroissant</option>
                </select>
              </div>
            </div>
          </CollapsibleFilters>

          {/* Ajout d'un produit : assistant « produit existant / nouveau produit » */}
          {!showAddForm && (
            <button
              type="button"
              onClick={() => {
                setNotice("");
                setShowAddForm(true);
              }}
              className="mb-4 bg-blue-600 text-white px-4 py-2 rounded flex items-center gap-2 hover:bg-blue-700 w-fit"
            >
              ➕ Ajouter un produit
            </button>
          )}
          {showAddForm && selectedHousehold && (
            <AddStockForm
              householdId={selectedHousehold}
              stockedProductIds={new Set(enrichedStocks.map((st) => st.productId))}
              onDone={handleAdded}
              onCancel={() => setShowAddForm(false)}
            />
          )}

          {/* Légende */}
          <div className="mb-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
            {Object.entries(STATUS_META).map(([k, v]) => (
              <div key={k} className="flex items-center gap-2">
                <div className={`w-3 h-3 rounded-full ${v.bg}`} />
                <span className="text-white text-sm">{v.label}</span>
              </div>
            ))}
          </div>

          {/* Liste des stocks */}
          {loading ? (
            <div role="status" className="text-center py-10 text-gray-300">Chargement…</div>
          ) : (
            <div className="space-y-4">
              {filteredStocks.length === 0 ? (
                <div className="text-center py-6 text-gray-300">Aucun produit trouvé</div>
              ) : (
                <>
                  {paginatedStocks.map((stock) => {
                    const key = getStockKey(stock);
                    const isEditing = editingKey === key;
                    const status = getStockStatus(stock);
                    const meta = STATUS_META[status];
                    return (
                      <div key={key} className="bg-[var(--bg-700)] rounded-lg p-4 relative">
                        {/* Badge statut */}
                        <div className={`absolute top-2 right-2 px-2 py-1 text-xs rounded-full text-white ${meta.bg}`}>
                          {meta.label}
                        </div>

                        {isEditing && editStock ? (
                          /* ---- Mode édition ---- */
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                              <div className="md:col-span-2">
                                <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-name`}>
                                  Nom dans ce foyer
                                </label>
                                <input
                                  id={`${uid}-name`}
                                  type="text"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                                />
                                <p className="text-gray-300 text-xs mt-1">
                                  Nom du catalogue (partagé) : {editStock.productName}.{" "}
                                  <Link to="/stocks/products" className="text-blue-300 underline">
                                    Modifier le produit
                                  </Link>
                                </p>
                              </div>
                              <div>
                                <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-11`}>En stock</label>
                                <input id={`${uid}-11`}
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={editStock.qty_in_stock}
                                  onChange={(e) => setEditStock({ ...editStock, qty_in_stock: Number(e.target.value) })}
                                  className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                                />
                              </div>
                              <div>
                                <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-12`}>Nécessaire</label>
                                <input id={`${uid}-12`}
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={editStock.qty_needed}
                                  onChange={(e) => setEditStock({ ...editStock, qty_needed: Number(e.target.value) })}
                                  className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                                />
                              </div>
                              <div>
                                <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-price`}>
                                  Prix d'une unité (€)
                                </label>
                                <input
                                  id={`${uid}-price`}
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={editPrice}
                                  onChange={(e) => setEditPrice(e.target.value)}
                                  className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                                />
                              </div>
                            </div>
                            {editStock.qty_in_stock !== editOriginalQty && (
                              <MovementKindChoice
                                legend="Cette modification de quantité est…"
                                value={editKind}
                                onChange={setEditKind}
                                countedLabel={
                                  editStock.qty_in_stock > editOriginalQty
                                    ? `Un achat de +${Math.round((editStock.qty_in_stock - editOriginalQty) * 100) / 100}`
                                    : `Une utilisation de ${Math.round((editOriginalQty - editStock.qty_in_stock) * 100) / 100}`
                                }
                                otherLabel="Une correction (non comptée dans le suivi mensuel)"
                                hint="Corriger une erreur de saisie ou un comptage : choisissez « correction »."
                              />
                            )}
                            <div className="flex gap-2">
                              <button onClick={saveEditing} className="bg-green-700 text-white px-4 py-2 rounded flex-1 hover:bg-green-800">
                                ✅ Sauvegarder
                              </button>
                              <button onClick={cancelEditing} className="bg-gray-500 text-white px-4 py-2 rounded flex-1 hover:bg-gray-600">
                                ✖️ Annuler
                              </button>
                            </div>
                          </>
                        ) : (
                          /* ---- Mode affichage ---- */
                          <>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4 pr-24">
                              <div>
                                <p className="text-gray-300 text-sm">Produit</p>
                                <p className="text-white font-medium">{stock.displayName}</p>
                                {stock.customName && (
                                  <p className="text-gray-300 text-xs">Catalogue : {stock.productName}</p>
                                )}
                                {stock.eans.length > 0 && (
                                  <p className="text-gray-300 text-xs">{stock.eans.join(" · ")}</p>
                                )}
                              </div>
                              <div>
                                <p className="text-gray-300 text-sm">En stock</p>
                                <p className="text-white font-medium">
                                  {stock.qty_in_stock} {stock.unit}
                                </p>
                              </div>
                              <div>
                                <p className="text-gray-300 text-sm">Nécessaire</p>
                                <p className="text-white font-medium">
                                  {stock.qty_needed} {stock.unit}
                                </p>
                                {stock.unitPrice !== null && (
                                  <p className="text-gray-300 text-xs">
                                    Prix : {stock.unitPrice.toLocaleString("fr-FR", { style: "currency", currency: "EUR" })} / unité
                                  </p>
                                )}
                              </div>
                              <div>
                                <p className="text-gray-300 text-sm">Dernière MAJ</p>
                                <p className="text-white font-medium">
                                  {new Date(stock.last_updated).toLocaleDateString("fr-FR", {
                                    day: "2-digit",
                                    month: "2-digit",
                                    year: "numeric",
                                  })}
                                </p>
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <button
                                onClick={() => startEditing(stock)}
                                className="bg-blue-600 text-white px-4 py-2 rounded flex-1 flex items-center justify-center gap-2 hover:bg-blue-700"
                              >
                                ✏️ Éditer
                              </button>
                              <button
                                onClick={() => handleDeleteStock(stock)}
                                className="bg-red-700 text-white px-4 py-2 rounded flex-1 flex items-center justify-center gap-2 hover:bg-red-800"
                              >
                                🗑️ Supprimer
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}

                  {/* Pagination */}
                  {totalPages > 1 && (
                    <div className="flex justify-center mt-6">
                      <nav className="inline-flex rounded-md shadow">
                        <button
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          disabled={currentPage === 1}
                          className="px-3 py-1 rounded-l-md border border-gray-600 bg-[var(--bg-700)] text-white disabled:opacity-50"
                        >
                          ← Précédent
                        </button>
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                          <button
                            key={page}
                            onClick={() => setCurrentPage(page)}
                            className={`px-3 py-1 border-t border-b border-gray-600 ${
                              currentPage === page
                                ? "bg-blue-600 text-white"
                                : "bg-[var(--bg-700)] text-white hover:bg-[var(--bg-600)]"
                            }`}
                          >
                            {page}
                          </button>
                        ))}
                        <button
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                          disabled={currentPage === totalPages}
                          className="px-3 py-1 rounded-r-md border border-gray-600 bg-[var(--bg-700)] text-white disabled:opacity-50"
                        >
                          Suivant →
                        </button>
                      </nav>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Stocks;