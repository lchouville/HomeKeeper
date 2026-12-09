import { useEffect, useId, useRef, useState } from "react";
import { usePageTitle } from "../lib/usePageTitle";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import { getCurrentUser, type AuthUser } from "../services/authService";
import {
  listProducts,
  getProductsUsedElsewhere,
  isAdmin,
  updateProduct,
  deleteProduct,
  attachEan,
  removeEan,
  type CatalogProduct,
} from "../services/productsService";
import { isValidEan } from "../lib/ean";

const errorText = (err: unknown) => (err instanceof Error ? err.message : "Une erreur est survenue");

type Edit = { id: string; name: string; unit: string; qty: number };

function Products() {
  usePageTitle("Produits");
  const uid = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [usedElsewhere, setUsedElsewhere] = useState<Set<string>>(new Set());
  const [admin, setAdmin] = useState(false);
  const [term, setTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Edit | null>(null);
  const [newEan, setNewEan] = useState<Record<string, string>>({}); // saisie d'un code-barres par produit
  const seq = useRef(0); // ignore les réponses d'une recherche déjà remplacée

  const load = async (search: string) => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const [list, shared, isAdm] = await Promise.all([listProducts(search), getProductsUsedElsewhere(), isAdmin()]);
      if (mine !== seq.current) return;
      setProducts(list);
      setUsedElsewhere(shared);
      setAdmin(isAdm);
    } catch (err) {
      if (mine === seq.current) setError(errorText(err));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  };

  useEffect(() => {
    getCurrentUser().then(setUser);
  }, []);

  // recherche différée : pas de requête à chaque frappe
  useEffect(() => {
    const t = setTimeout(() => load(term), 250);
    return () => clearTimeout(t);
  }, [term]);

  const run = async (action: () => Promise<void>, ok?: string) => {
    setError("");
    setNotice("");
    try {
      await action();
      if (ok) setNotice(ok);
      await load(term);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const saveEdit = () => {
    if (!editing) return;
    if (!editing.name.trim()) return setError("Le nom du produit est obligatoire.");
    if (editing.qty < 0) return setError("La quantité ne peut pas être négative.");
    run(async () => {
      await updateProduct(editing.id, editing);
      setEditing(null);
    }, "Produit modifié.");
  };

  const addEan = (p: CatalogProduct) => {
    const ean = (newEan[p.productId] ?? "").trim();
    if (!isValidEan(ean)) return setError("Code-barres invalide : 8, 12, 13 ou 14 chiffres avec une clé de contrôle correcte.");
    run(async () => {
      await attachEan(p.productId, ean);
      setNewEan((n) => ({ ...n, [p.productId]: "" }));
    }, `Code-barres ajouté à « ${p.name} ».`);
  };

  const input = "w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded";
  const label = "text-gray-300 text-sm block mb-1";

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Produits" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-2">Produits enregistrés</h1>
          <p className="text-gray-300 text-sm mb-4 max-w-3xl">
            Le catalogue est partagé entre les foyers. Vous pouvez modifier ou supprimer un produit tant qu'aucun autre
            foyer que les vôtres ne l'utilise ; ajouter un code-barres reste toujours possible.
          </p>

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

          <div className="mb-4 max-w-md">
            <label htmlFor={`${uid}-search`} className="text-white block mb-2">
              Rechercher un produit
            </label>
            <input
              id={`${uid}-search`}
              type="search"
              placeholder="Nom ou début du code-barres"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              className={input}
            />
          </div>

          {loading ? (
            <div role="status" className="text-center py-10 text-gray-300">Chargement…</div>
          ) : products.length === 0 ? (
            <p className="text-gray-300 text-center py-6">{term ? "Aucun produit trouvé" : "Aucun produit enregistré"}</p>
          ) : (
            <>
              <p role="status" className="text-gray-300 text-sm mb-2">
                {products.length} produit(s){products.length >= 100 ? " (100 premiers résultats : précisez la recherche)" : ""}
              </p>
              <ul className="space-y-4">
                {products.map((p) => {
                  const locked = usedElsewhere.has(p.productId) && !admin;
                  const isEditing = editing?.id === p.productId;
                  const eanValue = newEan[p.productId] ?? "";
                  return (
                    <li key={p.productId} className="bg-[var(--bg-700)] rounded-lg p-4">
                      {isEditing && editing ? (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                            <div className="sm:col-span-3">
                              <label htmlFor={`${uid}-n-${p.productId}`} className={label}>Nom du produit</label>
                              <input
                                id={`${uid}-n-${p.productId}`}
                                type="text"
                                value={editing.name}
                                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                                className={input}
                              />
                            </div>
                            <div>
                              <label htmlFor={`${uid}-u-${p.productId}`} className={label}>Unité</label>
                              <input
                                id={`${uid}-u-${p.productId}`}
                                type="text"
                                placeholder="kg, L, pièce"
                                value={editing.unit}
                                onChange={(e) => setEditing({ ...editing, unit: e.target.value })}
                                className={input}
                              />
                            </div>
                            <div>
                              <label htmlFor={`${uid}-q-${p.productId}`} className={label}>Qté / unité d'achat</label>
                              <input
                                id={`${uid}-q-${p.productId}`}
                                type="number"
                                min={0}
                                step="any"
                                value={editing.qty}
                                onChange={(e) => setEditing({ ...editing, qty: Number(e.target.value) })}
                                className={input}
                              />
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <button type="button" onClick={saveEdit} className="bg-green-700 text-white px-4 py-2 rounded hover:bg-green-800">
                              ✅ Enregistrer
                            </button>
                            <button type="button" onClick={() => setEditing(null)} className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600">
                              ✖️ Annuler
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h2 className="text-white font-medium">{p.name}</h2>
                            <p className="text-gray-300 text-sm">
                              {p.qty > 0 || p.unit ? `${p.qty} ${p.unit} par unité d'achat` : "Quantité par unité non renseignée"}
                            </p>
                            <p className="text-xs mt-1">
                              {p.myStocks > 0 && <span className="text-green-400">Dans le stock de vos foyers · </span>}
                              {usedElsewhere.has(p.productId) ? (
                                <span className="text-yellow-400">Utilisé par un autre foyer</span>
                              ) : (
                                <span className="text-gray-300">Utilisé uniquement par vos foyers</span>
                              )}
                            </p>
                          </div>
                          {!locked && (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setEditing({ id: p.productId, name: p.name, unit: p.unit, qty: p.qty })}
                                className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700"
                              >
                                ✏️ Modifier
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  confirm(
                                    `Supprimer « ${p.name} » ?` +
                                      (p.myStocks > 0
                                        ? ` Il sera aussi retiré du stock de vos foyers (${p.myStocks} ligne(s)).`
                                        : "")
                                  ) && run(() => deleteProduct(p.productId), `« ${p.name} » supprimé.`)
                                }
                                className="bg-red-700 text-white px-3 py-1 rounded text-sm hover:bg-red-800"
                              >
                                🗑️ Supprimer
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* codes-barres : un produit peut en avoir plusieurs (une référence par marque) */}
                      <div className="mt-3">
                        <p className="text-gray-300 text-sm mb-1">Codes-barres</p>
                        {p.eans.length === 0 ? (
                          <p className="text-gray-300 text-xs">Aucun code-barres</p>
                        ) : (
                          <ul className="flex flex-wrap gap-2">
                            {p.eans.map((e) => (
                              <li
                                key={e}
                                className={`inline-flex items-center gap-1 rounded bg-[var(--bg-900)] border border-[var(--bg-400)] text-sm text-white ${
                                  locked ? "px-2 py-1" : "pl-2"
                                }`}
                              >
                                {e}
                                {!locked && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      confirm(`Retirer le code-barres ${e} de « ${p.name} » ?`) &&
                                      run(() => removeEan(e), `Code-barres ${e} retiré.`)
                                    }
                                    aria-label={`Retirer le code-barres ${e}`}
                                    className="px-2 py-1 text-red-200 hover:text-white"
                                  >
                                    ×
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <div>
                            <label htmlFor={`${uid}-e-${p.productId}`} className="sr-only">
                              Ajouter un code-barres à {p.name}
                            </label>
                            <input
                              id={`${uid}-e-${p.productId}`}
                              type="text"
                              inputMode="numeric"
                              placeholder="Ajouter un code-barres"
                              value={eanValue}
                              onChange={(e) => setNewEan((n) => ({ ...n, [p.productId]: e.target.value }))}
                              onKeyDown={(e) => e.key === "Enter" && addEan(p)}
                              className="px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded w-56"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => addEan(p)}
                            disabled={!eanValue.trim()}
                            className="bg-indigo-600 text-white px-3 py-2 rounded text-sm hover:bg-indigo-700 disabled:opacity-50"
                          >
                            ➕ Ajouter
                          </button>
                        </div>
                      </div>

                      {locked && (
                        <p className="mt-3 text-yellow-400 text-xs">
                          🔒 Modification réservée : un autre foyer utilise ce produit. Vous pouvez seulement lui ajouter des
                          codes-barres.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Products;
