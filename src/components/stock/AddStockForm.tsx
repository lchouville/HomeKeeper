import { useEffect, useId, useRef, useState } from "react";
import { addStock } from "../../services/stocksService";
import {
  addProduct,
  attachEan,
  getProductByEan,
  getProductByName,
  searchProducts,
  type Product,
} from "../../services/productsService";
import { useBarcodeScanner } from "../../lib/useBarcodeScanner";
import MovementKindChoice from "./MovementKindChoice";
import { isValidEan } from "../../lib/ean";

type Props = {
  householdId: string;
  stockedProductIds: Set<string>; // produits déjà dans le stock de ce foyer
  onDone: (message?: string) => void; // ferme l'assistant (le parent recharge la liste)
  onCancel: () => void;
};

type Step = "choose" | "existing" | "new";

// Doublon détecté pendant la création : un produit porte déjà ce code-barres ou ce nom
type Duplicate = { kind: "ean" | "name"; product: Product };

const errorText = (err: unknown) => (err instanceof Error ? err.message : "Une erreur est survenue");

const field = "w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded disabled:opacity-50";
const label = "text-gray-300 text-sm block mb-1";

export default function AddStockForm({ householdId, stockedProductIds, onDone, onCancel }: Props) {
  const uid = useId();
  const [step, setStep] = useState<Step>("choose");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  // --- produit existant ---
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [selected, setSelected] = useState<Product | null>(null);
  const [pendingEan, setPendingEan] = useState(""); // code scanné inconnu, à rattacher au produit choisi
  const searchSeq = useRef(0);

  // --- nouveau produit ---
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [qtyPerPackage, setQtyPerPackage] = useState(1);
  const [ean, setEan] = useState("");
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null);

  // --- quantités du stock ---
  const [qtyInStock, setQtyInStock] = useState(0);
  const [qtyNeeded, setQtyNeeded] = useState(1);
  const [unitPrice, setUnitPrice] = useState(""); // prix d'une unité de stock, optionnel
  const [startKind, setStartKind] = useState<"counted" | "other">("other"); // la quantité de départ est-elle un achat ?

  const { videoRef, scanning, error: scanError, start, stop } = useBarcodeScanner((code) => onScanned(code));

  // ---------------------------------------------------------------------------
  // Recherche d'un produit existant (par nom), différée
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (step !== "existing") return;
    const seq = ++searchSeq.current;
    if (term.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const found = await searchProducts(term);
        if (seq === searchSeq.current) setResults(found);
      } catch (err) {
        setError(errorText(err));
      }
    }, 250);
    return () => clearTimeout(t);
  }, [term, step]);

  // ---------------------------------------------------------------------------
  // Scan (caméra) ou saisie d'un code-barres
  // ---------------------------------------------------------------------------

  const onScanned = async (code: string) => {
    setError("");
    if (!isValidEan(code)) {
      setError(`Code lu invalide (« ${code} ») : réessayez ou saisissez-le à la main.`);
      return;
    }
    if (step === "existing") {
      try {
        const found = (await getProductByEan(code))[0];
        if (found) {
          choose(found);
          setInfo(`Produit trouvé grâce au code-barres : « ${found.name} ».`);
        } else {
          // inconnu : on le garde pour le rattacher à un produit existant, ou créer un produit avec
          setSelected(null);
          setPendingEan(code);
          setInfo("");
        }
      } catch (err) {
        setError(errorText(err));
      }
    } else if (step === "new") {
      setEan(code);
      await checkEan(code);
    }
  };

  // Un produit porte-t-il déjà ce code-barres ? Si oui on propose de l'utiliser plutôt que d'en créer un second.
  const checkEan = async (code: string) => {
    const c = code.trim();
    if (!c || !isValidEan(c)) return setDuplicate((d) => (d?.kind === "ean" ? null : d));
    try {
      const found = (await getProductByEan(c))[0];
      setDuplicate(found ? { kind: "ean", product: found } : (d) => (d?.kind === "ean" ? null : d));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const checkName = async (value: string) => {
    const v = value.trim();
    if (!v) return setDuplicate((d) => (d?.kind === "name" ? null : d));
    try {
      const found = (await getProductByName(v))[0];
      setDuplicate((d) => (found ? (d?.kind === "ean" ? d : { kind: "name", product: found }) : d?.kind === "name" ? null : d));
    } catch (err) {
      setError(errorText(err));
    }
  };

  // ---------------------------------------------------------------------------
  // Passages d'une voie à l'autre
  // ---------------------------------------------------------------------------

  const choose = (p: Product) => {
    setSelected(p);
    setResults([]);
    setTerm("");
    setInfo("");
  };

  const goNew = (prefillEan = "") => {
    stop();
    setStep("new");
    setEan(prefillEan);
    setPendingEan("");
    setSelected(null);
    setDuplicate(null);
    setError("");
    setInfo("");
    if (prefillEan) void checkEan(prefillEan);
  };

  // « Utiliser ce produit » : on bascule vers l'existant. Un code-barres saisi mais pas encore connu du produit
  // lui sera rattaché à l'enregistrement.
  const switchToExisting = (d: Duplicate) => {
    stop();
    const typed = ean.trim();
    setStep("existing");
    setSelected(d.product);
    setPendingEan(typed && isValidEan(typed) && !d.product.eans.includes(typed) ? typed : "");
    setDuplicate(null);
    setError("");
    setInfo(d.kind === "ean" ? "Ce code-barres est déjà enregistré : on utilise ce produit." : "Un produit porte déjà ce nom : on l'utilise.");
  };

  const back = () => {
    stop();
    setStep("choose");
    setSelected(null);
    setPendingEan("");
    setDuplicate(null);
    setError("");
    setInfo("");
  };

  // ---------------------------------------------------------------------------
  // Enregistrement
  // ---------------------------------------------------------------------------

  const quantitiesOk = qtyInStock >= 0 && qtyNeeded >= 0;
  const alreadyStocked = !!selected && stockedProductIds.has(selected.productId);

  const saveExisting = async () => {
    if (!selected) return;
    if (!quantitiesOk) return setError("Les quantités ne peuvent pas être négatives.");
    if (unitPrice !== "" && Number(unitPrice) < 0) return setError("Le prix ne peut pas être négatif.");
    setBusy(true);
    setError("");
    try {
      if (pendingEan) await attachEan(selected.productId, pendingEan);
      if (alreadyStocked) {
        // déjà dans le stock : le code-barres rattaché suffit, on ne crée pas de seconde ligne
        onDone(`Code-barres rattaché à « ${selected.name} », déjà présent dans votre stock : quantités inchangées.`);
        return;
      }
      await addStock({
        householdId,
        productId: selected.productId,
        qty_in_stock: qtyInStock,
        qty_needed: qtyNeeded,
        counted: startKind === "counted",
        unitPrice: unitPrice === "" ? null : Number(unitPrice),
      });
      onDone(pendingEan ? `Produit ajouté au stock, code-barres rattaché à « ${selected.name} ».` : `« ${selected.name} » ajouté au stock.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const saveNew = async () => {
    const n = name.trim();
    const e = ean.trim();
    if (!n) return setError("Le nom du produit est obligatoire.");
    if (e && !isValidEan(e)) return setError("Code-barres invalide : vérifiez les chiffres.");
    if (!quantitiesOk) return setError("Les quantités ne peuvent pas être négatives.");
    if (unitPrice !== "" && Number(unitPrice) < 0) return setError("Le prix ne peut pas être négatif.");
    setBusy(true);
    setError("");
    try {
      // dernière vérification : le produit peut avoir été créé entre-temps par un autre foyer
      const byEan = e ? (await getProductByEan(e))[0] : undefined;
      const byName = byEan ? undefined : (await getProductByName(n))[0];
      if (byEan || byName) {
        setDuplicate({ kind: byEan ? "ean" : "name", product: (byEan ?? byName)! });
        return;
      }
      const product = await addProduct({ name: n, ean: e, qty: qtyPerPackage, unit });
      await addStock({
        householdId,
        productId: product.productId,
        qty_in_stock: qtyInStock,
        qty_needed: qtyNeeded,
        counted: startKind === "counted",
        unitPrice: unitPrice === "" ? null : Number(unitPrice),
      });
      onDone(`« ${product.name} » créé et ajouté au stock.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Morceaux d'affichage communs
  // ---------------------------------------------------------------------------

  // Toujours rendu (masqué hors scan) : le flux de la caméra doit pouvoir s'y attacher
  const viewfinder = (
    <div className={scanning ? "mb-4 rounded overflow-hidden border-2 border-indigo-500" : "hidden"}>
      <video ref={videoRef} className="w-full max-h-56 object-cover" muted playsInline aria-label="Aperçu de la caméra" />
      <p className="text-center text-indigo-300 text-xs py-1 bg-black/40">Pointez la caméra vers le code-barres</p>
    </div>
  );

  const scanButton = (
    <button
      type="button"
      onClick={scanning ? stop : start}
      className={`px-3 py-2 rounded text-white text-sm font-medium ${
        scanning ? "bg-red-700 hover:bg-red-800" : "bg-indigo-600 hover:bg-indigo-700"
      }`}
    >
      {scanning ? "⏹ Arrêter le scan" : "📷 Scanner un code-barres"}
    </button>
  );

  const quantityFields = (
    <>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
      <div>
        <label htmlFor={`${uid}-have`} className={label}>Quantité actuellement en stock</label>
        <input
          id={`${uid}-have`}
          type="number"
          min={0}
          step="any"
          value={qtyInStock}
          onChange={(e) => setQtyInStock(Number(e.target.value))}
          className={field}
        />
      </div>
      <div>
        <label htmlFor={`${uid}-need`} className={label}>Quantité souhaitée (seuil)</label>
        <input
          id={`${uid}-need`}
          type="number"
          min={0}
          step="any"
          value={qtyNeeded}
          onChange={(e) => setQtyNeeded(Number(e.target.value))}
          className={field}
        />
      </div>
      <div>
        <label htmlFor={`${uid}-price`} className={label}>Prix d'une unité (€, optionnel)</label>
        <input
          id={`${uid}-price`}
          type="number"
          min={0}
          step="0.01"
          value={unitPrice}
          onChange={(e) => setUnitPrice(e.target.value)}
          className={field}
        />
      </div>
    </div>
    {qtyInStock > 0 && (
      <MovementKindChoice
        legend="La quantité en stock est…"
        value={startKind}
        onChange={setStartKind}
        countedLabel={`Un achat de ${qtyInStock} (compté dans le suivi mensuel)`}
        otherLabel="Un stock de départ (non compté)"
        hint="Le suivi mensuel des achats et des coûts ne compte que les achats."
      />
    )}
    </>
  );

  const messages = (
    <>
      {scanError && <p role="alert" className="text-red-200 text-sm mb-3">⚠️ {scanError}</p>}
      {error && <p role="alert" className="text-red-200 text-sm mb-3">⚠️ {error}</p>}
      {info && <p role="status" className="text-green-400 text-sm mb-3">✅ {info}</p>}
    </>
  );

  // ---------------------------------------------------------------------------
  // Rendu
  // ---------------------------------------------------------------------------

  return (
    <section aria-labelledby={`${uid}-title`} className="mb-6 bg-[var(--bg-700)] p-4 rounded-lg">
      <h2 id={`${uid}-title`} className="text-white font-semibold mb-4">
        {step === "choose" ? "Ajouter un produit au stock" : step === "existing" ? "Produit existant" : "Nouveau produit"}
      </h2>

      {/* Étape 1 : de quel cas s'agit-il ? */}
      {step === "choose" && (
        <>
          <p className="text-gray-300 text-sm mb-3">Le produit est-il déjà enregistré dans le catalogue ?</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            <button
              type="button"
              onClick={() => setStep("existing")}
              className="text-left rounded border border-[var(--bg-400)] bg-[var(--bg-900)] p-4 hover:bg-[var(--bg-800)]"
            >
              <span className="block text-white font-medium">📦 Produit existant</span>
              <span className="block text-gray-300 text-sm mt-1">Je le retrouve par son nom ou en scannant son code-barres.</span>
            </button>
            <button
              type="button"
              onClick={() => goNew()}
              className="text-left rounded border border-[var(--bg-400)] bg-[var(--bg-900)] p-4 hover:bg-[var(--bg-800)]"
            >
              <span className="block text-white font-medium">✨ Nouveau produit</span>
              <span className="block text-gray-300 text-sm mt-1">Je le crée (le code-barres peut être scanné). Un doublon sera signalé.</span>
            </button>
          </div>
          <button type="button" onClick={onCancel} className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600">
            ✖️ Annuler
          </button>
        </>
      )}

      {/* Voie « produit existant » */}
      {step === "existing" && (
        <>
          <button type="button" onClick={back} className="text-blue-300 underline text-sm mb-2 py-2">
            ← Changer de choix
          </button>
          {messages}
          {viewfinder}

          {!selected && (
            <div className="mb-4">
              <div className="flex flex-wrap items-end gap-2 mb-2">
                <div className="flex-1 min-w-[12rem]">
                  <label htmlFor={`${uid}-search`} className={label}>Rechercher par nom</label>
                  <input
                    id={`${uid}-search`}
                    type="search"
                    placeholder="Ex : dentifrice"
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    className={field}
                  />
                </div>
                {scanButton}
              </div>

              {term.trim().length >= 2 && (
                <p role="status" className="text-gray-300 text-xs mb-1">{results.length} produit(s) trouvé(s)</p>
              )}
              <ul className="space-y-1">
                {results.map((p) => (
                  <li key={p.productId}>
                    <button
                      type="button"
                      onClick={() => choose(p)}
                      className="w-full text-left rounded bg-[var(--bg-900)] border border-[var(--bg-400)] px-3 py-2 text-white hover:bg-[var(--bg-800)]"
                    >
                      {p.name}
                      <span className="ml-2 text-xs text-gray-300">
                        {p.eans.length} code(s)-barres{stockedProductIds.has(p.productId) ? " · déjà dans votre stock" : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              {/* code-barres scanné mais inconnu */}
              {pendingEan && (
                <div className="mt-3 rounded border border-yellow-400 p-3">
                  <p className="text-yellow-400 text-sm mb-2">
                    ⚠️ Le code-barres <strong>{pendingEan}</strong> ne correspond à aucun produit.
                  </p>
                  <p className="text-gray-300 text-sm mb-2">
                    Cherchez ci-dessus le produit dont c'est une autre référence (autre marque…) pour le lui rattacher, ou :
                  </p>
                  <button
                    type="button"
                    onClick={() => goNew(pendingEan)}
                    className="bg-blue-600 text-white px-3 py-2 rounded text-sm hover:bg-blue-700"
                  >
                    ✨ Créer un nouveau produit avec ce code-barres
                  </button>
                </div>
              )}
            </div>
          )}

          {selected && (
            <>
              <div className="mb-4 rounded bg-[var(--bg-900)] border border-[var(--bg-400)] p-3">
                <p className="text-white font-medium">{selected.name}</p>
                <p className="text-gray-300 text-xs">
                  {selected.qty > 0 || selected.unit ? `${selected.qty} ${selected.unit} par unité d'achat` : "Quantité par unité non renseignée"}
                  {selected.eans.length > 0 && ` · ${selected.eans.join(" · ")}`}
                </p>
                {pendingEan && (
                  <p className="text-green-400 text-sm mt-1">Le code-barres {pendingEan} sera rattaché à ce produit.</p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                    setPendingEan("");
                    setInfo("");
                  }}
                  className="text-blue-300 underline text-sm mt-1"
                >
                  Choisir un autre produit
                </button>
              </div>

              {alreadyStocked ? (
                <p role="status" className="text-yellow-400 text-sm mb-3">
                  ⚠️ Ce produit est déjà dans le stock de ce foyer : modifiez ses quantités dans la liste.
                  {pendingEan ? " Vous pouvez tout de même rattacher le code-barres." : ""}
                </p>
              ) : (
                quantityFields
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={saveExisting}
                  disabled={busy || (alreadyStocked && !pendingEan)}
                  className="bg-green-700 text-white px-4 py-2 rounded hover:bg-green-800 disabled:opacity-50"
                >
                  {alreadyStocked ? "✅ Rattacher le code-barres" : "✅ Ajouter au stock"}
                </button>
                <button type="button" onClick={onCancel} className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600">
                  ✖️ Annuler
                </button>
              </div>
            </>
          )}

          {!selected && (
            <button type="button" onClick={onCancel} className="mt-2 bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600">
              ✖️ Annuler
            </button>
          )}
        </>
      )}

      {/* Voie « nouveau produit » */}
      {step === "new" && (
        <>
          <button type="button" onClick={back} className="text-blue-300 underline text-sm mb-2 py-2">
            ← Changer de choix
          </button>
          {messages}
          {viewfinder}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-4">
            <div className="sm:col-span-2 md:col-span-4">
              <label htmlFor={`${uid}-ean`} className={label}>Code-barres (optionnel)</label>
              <div className="flex flex-wrap gap-2">
                <input
                  id={`${uid}-ean`}
                  type="text"
                  inputMode="numeric"
                  placeholder="Ex : 3017620422003"
                  value={ean}
                  onChange={(e) => setEan(e.target.value)}
                  onBlur={(e) => checkEan(e.target.value)}
                  className={`${field} flex-1 min-w-[12rem]`}
                />
                {scanButton}
              </div>
              {ean.trim() && !isValidEan(ean.trim()) && (
                <p className="text-yellow-400 text-xs mt-1">
                  ⚠️ Code-barres invalide (8, 12, 13 ou 14 chiffres avec une clé de contrôle correcte).
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor={`${uid}-name`} className={label}>
                Nom du produit <span className="text-red-200">*</span>
              </label>
              <input
                id={`${uid}-name`}
                type="text"
                placeholder="Ex : Pâtes spaghetti 500g"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={(e) => checkName(e.target.value)}
                className={field}
              />
            </div>
            <div>
              <label htmlFor={`${uid}-unit`} className={label}>Unité</label>
              <input
                id={`${uid}-unit`}
                type="text"
                placeholder="Ex : kg, L, pièce"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className={field}
              />
            </div>
            <div>
              <label htmlFor={`${uid}-qty`} className={label}>Qté / unité d'achat</label>
              <input
                id={`${uid}-qty`}
                type="number"
                min={0}
                step="any"
                value={qtyPerPackage}
                onChange={(e) => setQtyPerPackage(Number(e.target.value))}
                className={field}
              />
            </div>
          </div>

          {/* doublon : on propose d'utiliser le produit existant plutôt que d'en créer un autre */}
          {duplicate && (
            <div role="alert" className="mb-4 rounded border border-yellow-400 p-3">
              <p className="text-yellow-400 text-sm mb-2">
                ⚠️{" "}
                {duplicate.kind === "ean"
                  ? `Ce code-barres est déjà enregistré pour « ${duplicate.product.name} ».`
                  : `Un produit « ${duplicate.product.name} » existe déjà.`}{" "}
                Mieux vaut l'utiliser que d'en créer un second.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => switchToExisting(duplicate)}
                  className="bg-green-700 text-white px-3 py-2 rounded text-sm hover:bg-green-800"
                >
                  ✅ Utiliser « {duplicate.product.name} »
                </button>
                {duplicate.kind === "name" && (
                  <button
                    type="button"
                    onClick={() => setDuplicate(null)}
                    className="bg-gray-500 text-white px-3 py-2 rounded text-sm hover:bg-gray-600"
                  >
                    Non, c'est un autre produit (autre nom)
                  </button>
                )}
              </div>
            </div>
          )}

          {quantityFields}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={saveNew}
              disabled={busy || !name.trim() || duplicate?.kind === "ean"}
              className="bg-green-700 text-white px-4 py-2 rounded hover:bg-green-800 disabled:opacity-50"
            >
              ✅ Créer et ajouter au stock
            </button>
            <button type="button" onClick={onCancel} className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600">
              ✖️ Annuler
            </button>
          </div>
        </>
      )}
    </section>
  );
}
