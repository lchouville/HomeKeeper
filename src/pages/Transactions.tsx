import { Fragment, useEffect, useState, useId } from "react";
import CollapsibleFilters from "../components/ui/CollapsibleFilters";
import { usePageTitle } from "../lib/usePageTitle";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import { getBankAccounts, type BankAccount } from "../services/bankAccountsService";
import { getEnvelopes, type Envelope } from "../services/envelopesService";
import EnvelopeChip from "../components/ui/EnvelopeChip";
import {
  generateRecurring,
  getTransactions,
  addTransaction,
  validateTransaction,
  unvalidateTransaction,
  updateTransaction,
  updateRecurringFrom,
  setTransactionsEnvelope,
  stopRecurring,
  deleteTransaction,
  addTransfer,
  updateTransfer,
  setTransferStatus,
  deleteTransfer,
  getRecurring,
  addRecurring,
  deleteRecurring,
  type Transaction,
  type Recurring,
  type Frequency,
} from "../services/transactionsService";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const day = (d: string) => new Date(d).toLocaleDateString("fr-FR");
const today = () => new Date().toISOString().split("T")[0];

const FREQ: Record<Frequency, string> = { weekly: "Chaque semaine", monthly: "Chaque mois", yearly: "Chaque année" };

type Tab = "history" | "upcoming" | "recurring";
type SortBy = "date" | "amount" | "label";
type GroupBy = "none" | "month" | "account" | "kind" | "envelope";
type Header = { title: string; count: number; total: number };
type Mode = "done" | "planned" | "recurring" | "transfer";

type Form = {
  mode: Mode;
  income: boolean;
  label: string;
  amount: number; // toujours positif, le signe vient de `income` ; pour un salaire : le net
  salary: boolean; // revenu de type salaire : on saisit aussi le brut
  gross: number;
  envelopeId: string; // "" = sans enveloppe
  accountId: string; // compte débité pour un virement
  toAccountId: string; // virement : compte crédité
  date: string;
  frequency: Frequency;
  endDate: string;
};

const emptyForm = (accountId: string): Form => ({
  mode: "planned",
  income: false,
  label: "",
  amount: 0,
  salary: false,
  gross: 0,
  envelopeId: "",
  accountId,
  toAccountId: "",
  date: today(),
  frequency: "monthly",
  endDate: "",
});

function Transactions() {
  usePageTitle("Mouvements");
  const uid = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [selectedHousehold, setSelectedHousehold] = useState("");
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [envelopes, setEnvelopes] = useState<Envelope[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [recurring, setRecurring] = useState<Recurring[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>("upcoming");
  const [form, setForm] = useState<Form | null>(null);
  // recherche / filtres / tri / regroupement (onglets À venir et Historique ; recherche + compte aussi pour Récurrentes)
  const [q, setQ] = useState("");
  const [accFilter, setAccFilter] = useState("");
  const [bulkEnv, setBulkEnv] = useState(""); // enveloppe à attribuer en lot : "" = aucune choisie, "none" = retirer
  const [envFilter, setEnvFilter] = useState(""); // "" = toutes, "none" = sans enveloppe, sinon id
  const [dirFilter, setDirFilter] = useState<"all" | "in" | "out">("all");
  const [sortBy, setSortBy] = useState<SortBy>("date");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [groupBy, setGroupBy] = useState<GroupBy>("none");
  // correction d'un mouvement existant (libellé, montant, date) ; amount toujours positif, le signe vient de `income`
  // scope : pour une échéance récurrente, « one » = cette échéance seule, « following » = elle et les suivantes (règle incluse)
  const [editing, setEditing] = useState<{
    id: string;
    label: string;
    income: boolean;
    amount: number;
    salary: boolean;
    gross: number;
    envelopeId: string;
    transferId: string | null; // virement : on corrige libellé, montant et date des deux mouvements
    date: string;
    origDate: string;
    recurringId: string | null;
    scope: "one" | "following";
  } | null>(null);
  const [stopping, setStopping] = useState<{ id: string; date: string } | null>(null);

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "?";

  const load = async (householdId: string) => {
    setSelectedHousehold(householdId);
    if (!householdId) return;
    setLoading(true);
    try {
      await generateRecurring(householdId);
      const [acc, tx, rec, env] = await Promise.all([
        getBankAccounts(householdId),
        getTransactions(householdId),
        getRecurring(householdId),
        getEnvelopes(householdId),
      ]);
      setAccounts(acc);
      setEnvelopes(env);
      setTransactions(tx);
      setRecurring(rec);
    } catch (err) {
      console.error("Erreur chargement mouvements :", err);
    } finally {
      setLoading(false);
    }
  };

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
      await load(selectedHousehold);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSave = () => {
    if (!form || !form.accountId || !formOk(form)) return;
    if (form.mode === "transfer") {
      run(async () => {
        await addTransfer({
          household: selectedHousehold,
          fromId: form.accountId,
          toId: form.toAccountId,
          amount: form.amount,
          label: form.label.trim() || "Virement",
          date: form.date,
          status: form.date <= today() ? "done" : "planned", // daté d'aujourd'hui ou avant : passé tout de suite
        });
        setForm(null);
      });
      return;
    }
    const amount = form.income ? form.amount : -form.amount;
    const gross = form.income && form.salary ? form.gross : null;
    const base = {
      household: selectedHousehold,
      accountId: form.accountId,
      label: form.label.trim(),
      amount,
      envelopeId: form.envelopeId || null,
    };
    run(async () => {
      if (form.mode === "recurring") {
        await addRecurring({ ...base, gross, frequency: form.frequency, nextDate: form.date, endDate: form.endDate || null });
      } else {
        await addTransaction({ ...base, gross, date: form.date, status: form.mode === "done" ? "done" : "planned" });
      }
      setForm(null);
    });
  };

  useEffect(() => {
    (async () => {
      try {
        const currentUser = await getCurrentUser();
        setUser(currentUser);
        if (!currentUser) return;
        const hs = (await getUserHouseholds(currentUser.id)).flat();
        setHouseholds(hs);
        if (hs.length > 0) load(hs[0].id);
      } catch (err) {
        console.error("Erreur init :", err);
      }
    })();
  }, []);

  const needle = q.trim().toLowerCase().replace(",", ".");
  const envelopeOf = (id: string | null) => envelopes.find((e) => e.id === id);
  const matches = (text: string, accountId: string, amount: number, envelopeId: string | null) =>
    (!accFilter || accountId === accFilter) &&
    (!envFilter || (envFilter === "none" ? envelopeId === null : envelopeId === envFilter)) &&
    (!needle ||
      text.toLowerCase().includes(needle) ||
      accountName(accountId).toLowerCase().includes(needle) ||
      (envelopeOf(envelopeId)?.name.toLowerCase().includes(needle) ?? false) ||
      String(Math.abs(amount)).includes(needle));
  const filtersActive = !!(q || accFilter || envFilter || dirFilter !== "all");

  const GROUP_KIND: Record<string, string> = {
    transfer: "Virements",
    correction: "Corrections de solde",
    recurring: "Récurrents",
    once: "Ponctuels",
  };
  const groupKey = (t: Transaction) =>
    groupBy === "month"
      ? t.date.slice(0, 7)
      : groupBy === "account"
        ? t.accountId
        : groupBy === "envelope"
          ? (t.envelopeId ?? "none")
          : t.transferId
            ? "transfer"
            : t.correction
            ? "correction"
            : t.recurringId
              ? "recurring"
              : "once";
  const groupTitle = (key: string) =>
    groupBy === "month"
      ? new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })
      : groupBy === "account"
        ? accountName(key)
        : groupBy === "envelope"
          ? key === "none"
            ? "Sans enveloppe"
            : `${envelopeOf(key)?.icon ?? ""} ${envelopeOf(key)?.name ?? "?"}`
          : GROUP_KIND[key];

  // filtre + tri + regroupement : renvoie la liste à plat (groupes contigus) et l'en-tête de chaque groupe,
  // indexé par l'id de son premier mouvement (row() l'affiche avant la ligne)
  const organize = (list: Transaction[]) => {
    const dir = sortOrder === "asc" ? 1 : -1;
    const sorted = list
      .filter(
        (t) =>
          matches(t.label, t.accountId, t.amount, t.envelopeId) &&
          (dirFilter === "all" || (dirFilter === "in") === t.amount > 0)
      )
      .sort(
        (a, b) =>
          dir *
          (sortBy === "amount"
            ? a.amount - b.amount
            : sortBy === "label"
              ? a.label.localeCompare(b.label, "fr")
              : a.date.localeCompare(b.date))
      );
    if (groupBy === "none") return { items: sorted, headers: new Map<string, Header>() };

    const groups = new Map<string, Transaction[]>(); // ordre de première apparition
    sorted.forEach((t) => groups.set(groupKey(t), [...(groups.get(groupKey(t)) ?? []), t]));
    const headers = new Map<string, Header>();
    groups.forEach((items, key) =>
      headers.set(items[0].id, { title: groupTitle(key), count: items.length, total: items.reduce((s, t) => s + t.amount, 0) })
    );
    return { items: [...groups.values()].flat(), headers };
  };

  const u = organize(transactions.filter((t) => t.status === "planned"));
  const h = organize(transactions.filter((t) => t.status === "done"));
  const upcoming = u.items;
  const history = h.items;
  const headers = new Map([...u.headers, ...h.headers]);
  const upcomingTotal = upcoming.reduce((s, t) => s + t.amount, 0);
  const historyTotal = history.reduce((s, t) => s + t.amount, 0);
  const bulkList = (tab === "upcoming" ? upcoming : history).filter((t) => !t.transferId); // pas d'enveloppe sur un virement
  const recurringView = recurring.filter((r) => matches(r.label, r.accountId, r.amount, r.envelopeId));

  const amountCell = (n: number) => (
    <span className={n < 0 ? "text-red-200" : "text-green-400"}>{eur(n)}</span>
  );

  const input = "w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded";
  const label = "text-gray-300 text-sm block mb-1";

  // Salaire : le montant de l'opération est le net (ce qui arrive sur le compte), le brut est informatif
  const salaryOk = (income: boolean, salary: boolean, gross: number, net: number) =>
    !(income && salary) || (gross > 0 && gross >= net);

  // virement : deux comptes différents et un montant ; libellé facultatif
  const formOk = (f: Form) =>
    f.mode === "transfer"
      ? f.amount > 0 && !!f.toAccountId && f.toAccountId !== f.accountId
      : !!f.label.trim() && !!f.amount && salaryOk(f.income, f.salary, f.gross, f.amount);

  const partnerName = (t: Transaction) => {
    const other = transactions.find((x) => x.transferId === t.transferId && x.id !== t.id);
    return other ? accountName(other.accountId) : "?";
  };

  // idp : préfixe d'id distinct pour chaque usage (formulaire d'ajout « a » / édition d'une ligne « e »)
  const salaryFields = (
    idp: string,
    income: boolean,
    salary: boolean,
    gross: number,
    net: number,
    setSalary: (v: boolean) => void,
    setGross: (v: number) => void
  ) =>
    income && (
      <>
        <div className="flex items-end">
          <label className="flex items-center gap-2 text-white text-sm py-2">
            <input type="checkbox" checked={salary} onChange={(e) => setSalary(e.target.checked)} />
            💼 Salaire (brut et net)
          </label>
        </div>
        {salary && (
          <div>
            <label className={label} htmlFor={`${uid}-${idp}-gross`}>Brut (€)</label>
            <input id={`${uid}-${idp}-gross`}
              type="number"
              min={0}
              step="0.01"
              value={gross}
              onChange={(e) => setGross(Number(e.target.value))}
              className={input}
            />
            {!salaryOk(income, salary, gross, net) && (
              <p className="text-red-200 text-xs mt-1">Le brut doit être supérieur ou égal au net</p>
            )}
          </div>
        )}
      </>
    );

  const envelopeSelect = (idp: string, value: string, onChange: (v: string) => void) => (
    <div>
      <label className={label} htmlFor={`${uid}-${idp}-env`}>Enveloppe</label>
      <select id={`${uid}-${idp}-env`} value={value} onChange={(e) => onChange(e.target.value)} className={input}>
        <option value="">Sans enveloppe</option>
        {envelopes.map((e) => (
          <option key={e.id} value={e.id}>
            {e.icon} {e.name}
          </option>
        ))}
      </select>
    </div>
  );

  // attribution rapide : changer l'enveloppe d'une opération sans ouvrir l'édition
  const quickEnvelope = (t: Transaction) =>
    envelopes.length > 0 &&
    !t.transferId && (
      <select
        value={t.envelopeId ?? ""}
        onChange={(e) => run(() => setTransactionsEnvelope([t.id], e.target.value || null))}
        aria-label={`Enveloppe de ${t.label}`}
        title="Attribuer à une enveloppe"
        className="bg-[var(--bg-900)] border border-[var(--bg-400)] text-white text-xs rounded px-1 py-1 max-w-[9rem]"
      >
        <option value="">Sans enveloppe</option>
        {envelopes.map((e) => (
          <option key={e.id} value={e.id}>
            {e.icon} {e.name}
          </option>
        ))}
      </select>
    );

  const grossLine = (gross: number | null, net: number) =>
    gross !== null && (
      <p className="text-gray-300 text-xs">
        Brut {eur(gross)} · net {eur(net)} · prélèvements {eur(gross - net)} ({Math.round((1 - net / gross) * 100)} %)
      </p>
    );

  const saveEdit = () => {
    if (!editing || !editing.label.trim() || !editing.amount || !editing.date) return;
    if (!salaryOk(editing.income, editing.salary, editing.gross, editing.amount)) return;
    run(async () => {
      const label = editing.label.trim();
      if (editing.transferId) {
        await updateTransfer(editing.transferId, { label, amount: editing.amount, date: editing.date });
        setEditing(null);
        return;
      }
      const amount = editing.income ? editing.amount : -editing.amount;
      const gross = editing.income && editing.salary ? editing.gross : null;
      const envelopeId = editing.envelopeId || null;
      await updateTransaction(editing.id, { label, amount, gross, envelopeId, date: editing.date });
      if (editing.recurringId && editing.scope === "following") {
        await updateRecurringFrom(editing.recurringId, { label, amount, gross, envelopeId }, editing.origDate);
      }
      setEditing(null);
    });
  };

  const editBtn = (t: Transaction) => (
    <button
      onClick={() =>
        setEditing({
          id: t.id,
          label: t.label,
          income: t.amount > 0,
          amount: Math.abs(t.amount),
          salary: t.gross !== null,
          gross: t.gross ?? 0,
          envelopeId: t.envelopeId ?? "",
          transferId: t.transferId,
          date: t.date,
          origDate: t.date,
          recurringId: t.recurringId,
          scope: "one",
        })
      }
      title="Corriger le libellé, le montant ou la date"
      aria-label={`Modifier ${t.label}`}
      className="p-1 text-blue-300 hover:text-blue-200"
    >
      ✏️
    </button>
  );

  const row = (t: Transaction, actions: React.ReactNode) => {
    const head = headers.get(t.id);
    const headEl = head && (
      <div className="flex items-center justify-between text-sm text-gray-300 border-b border-gray-600 pb-1 pt-3">
        <span className="capitalize">
          {head.title} <span className="text-gray-300">({head.count})</span>
        </span>
        {amountCell(head.total)}
      </div>
    );
    if (editing?.id === t.id) {
      return (
        <Fragment key={t.id}>
          {headEl}
        <div className="bg-[var(--bg-700)] rounded-lg p-3">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-3">
            <div className="sm:col-span-2">
              <label className={label} htmlFor={`${uid}-3`}>Libellé</label>
              <input id={`${uid}-3`}
                type="text"
                value={editing.label}
                onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                className={input}
              />
            </div>
            {!editing.transferId && (
              <div>
                <label className={label} htmlFor={`${uid}-4`}>Sens</label>
                <select id={`${uid}-4`}
                  value={editing.income ? "in" : "out"}
                  onChange={(e) => setEditing({ ...editing, income: e.target.value === "in" })}
                  className={input}
                >
                  <option value="out">Dépense</option>
                  <option value="in">Revenu</option>
                </select>
              </div>
            )}
            <div>
              <label className={label} htmlFor={`${uid}-5`}>{editing.income && editing.salary ? "Net (€)" : "Montant (€)"}</label>
              <input id={`${uid}-5`}
                type="number"
                min={0}
                step="0.01"
                value={editing.amount}
                onChange={(e) => setEditing({ ...editing, amount: Number(e.target.value) })}
                className={input}
              />
            </div>
            {!editing.transferId &&
              salaryFields(
              "e",
              editing.income,
              editing.salary,
              editing.gross,
              editing.amount,
              (v) => setEditing({ ...editing, salary: v }),
              (v) => setEditing({ ...editing, gross: v })
            )}
            <div>
              <label className={label} htmlFor={`${uid}-6`}>Date</label>
              <input id={`${uid}-6`}
                type="date"
                value={editing.date}
                onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                className={input}
              />
            </div>
            {!editing.transferId && envelopeSelect("e", editing.envelopeId, (v) => setEditing({ ...editing, envelopeId: v }))}
          </div>
          {t.recurringId && (
            <div className="mb-3">
              <label className={label} htmlFor={`${uid}-7`}>Appliquer à</label>
              <select id={`${uid}-7`}
                value={editing.scope}
                onChange={(e) => setEditing({ ...editing, scope: e.target.value as "one" | "following" })}
                className={input}
              >
                <option value="one">Cette échéance seulement</option>
                <option value="following">Cette échéance et les suivantes (change aussi la récurrence)</option>
              </select>
            </div>
          )}
          {t.status === "done" && (
            <p className="text-yellow-400 text-xs mb-3">⚠️ Opération passée : le solde du compte sera recalculé.</p>
          )}
          <div className="flex gap-2">
            <button
              onClick={saveEdit}
              disabled={
                !editing.label.trim() ||
                !editing.amount ||
                !editing.date ||
                !salaryOk(editing.income, editing.salary, editing.gross, editing.amount)
              }
              className="bg-green-700 text-white px-4 py-2 rounded hover:bg-green-800 disabled:opacity-50"
            >
              ✅ Enregistrer
            </button>
            <button onClick={() => setEditing(null)} className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600">
              ✖️ Annuler
            </button>
          </div>
        </div>
        </Fragment>
      );
    }
    return (
      <Fragment key={t.id}>
        {headEl}
      <div className="bg-[var(--bg-700)] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-white font-medium">
            {t.label} {t.recurringId && <span title="Récurrent">🔁</span>}{" "}
            {t.transferId && (
              <span className="text-xs text-blue-300">
                ↔ {t.amount < 0 ? "vers" : "depuis"} {partnerName(t)}{" "}
              </span>
            )}
            <EnvelopeChip envelope={envelopeOf(t.envelopeId)} />
            {t.correction && <span className="ml-2 text-xs text-gray-300">🛠 correction</span>}
          </p>
          <p className="text-gray-300 text-xs">{day(t.date)} · {accountName(t.accountId)}</p>
          {grossLine(t.gross, t.amount)}
        </div>
        <div className="flex items-center gap-3">
          {amountCell(t.amount)}
          {actions}
        </div>
      </div>
      </Fragment>
    );
  };

  // on ne peut annuler que les opérations passées du mois en cours
  const canUndo = (t: Transaction) => t.date.slice(0, 7) === today().slice(0, 7);

  const undoBtn = (t: Transaction) => (
    <button
      onClick={() =>
        confirm(`Annuler "${t.label}" ? Elle repassera dans « À venir » et le solde sera corrigé.`) &&
        run(() => (t.transferId ? setTransferStatus(t.transferId, "planned") : unvalidateTransaction(t.id)))
      }
      title="Remettre en « À venir » (noté passé par erreur)"
      className="bg-yellow-700 text-white px-2 py-1 rounded text-sm hover:bg-yellow-800"
    >
      ↩ Annuler
    </button>
  );

  const delBtn = (t: Transaction) => (
    <button
      onClick={() =>
        confirm(t.transferId ? "Supprimer ce virement ? Les deux mouvements seront supprimés." : `Supprimer "${t.label}" ?`) &&
        run(() => (t.transferId ? deleteTransfer(t.transferId) : deleteTransaction(t.id)))
      }
      aria-label={`Supprimer ${t.label}`}
      className="p-1 text-red-200 hover:text-white"
    >
      🗑️
    </button>
  );

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Finances" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-4">Mouvements</h1>

          <div className="mb-4">
            <label className="text-white block mb-2" htmlFor={`${uid}-8`}>Sélectionnez un foyer :</label>
            <select id={`${uid}-8`}
              className="rounded bg-[var(--bg-700)] text-white p-2 w-full max-w-xs"
              value={selectedHousehold}
              onChange={(e) => load(e.target.value)}
            >
              <option value="">— Choisir un foyer —</option>
              {households.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          </div>

          {selectedHousehold && accounts.length === 0 && !loading && (
            <p className="text-gray-300 mb-4">Créez d'abord un compte dans « Comptes ».</p>
          )}

          {selectedHousehold && accounts.length > 0 && !form && (
            <button
              onClick={() => setForm(emptyForm(accounts[0].id))}
              className="mb-4 bg-blue-600 text-white px-4 py-2 rounded w-fit hover:bg-blue-700"
            >
              ➕ Ajouter
            </button>
          )}

          {form && (
            <div className="mb-6 bg-[var(--bg-700)] p-4 rounded-lg">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className={label} htmlFor={`${uid}-9`}>Type</label>
                  <select id={`${uid}-9`}
                    value={form.mode}
                    onChange={(e) => setForm({ ...form, mode: e.target.value as Mode })}
                    className={input}
                  >
                    <option value="planned">Prévu (anniversaire, sortie…)</option>
                    <option value="recurring">Récurrent (loyer, facture, abonnement)</option>
                    <option value="done">Déjà effectué</option>
                    <option value="transfer">Virement entre comptes / livrets</option>
                  </select>
                </div>
                {form.mode !== "transfer" && (
                  <div>
                    <label className={label} htmlFor={`${uid}-10`}>Sens</label>
                    <select id={`${uid}-10`}
                      value={form.income ? "in" : "out"}
                      onChange={(e) => setForm({ ...form, income: e.target.value === "in" })}
                      className={input}
                    >
                      <option value="out">Dépense</option>
                      <option value="in">Revenu</option>
                    </select>
                  </div>
                )}
                <div>
                  <label className={label} htmlFor={`${uid}-11`}>{form.mode === "transfer" ? "Du compte / livret" : "Compte / livret"}</label>
                  <select id={`${uid}-11`}
                    value={form.accountId}
                    onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                    className={input}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.parentId ? `↳ ${a.name} (${accountName(a.parentId)})` : a.name}
                      </option>
                    ))}
                  </select>
                </div>
                {form.mode === "transfer" && (
                  <div>
                    <label className={label} htmlFor={`${uid}-12`}>Vers le compte / livret</label>
                    <select id={`${uid}-12`}
                      value={form.toAccountId}
                      onChange={(e) => setForm({ ...form, toAccountId: e.target.value })}
                      className={input}
                    >
                      <option value="">— Choisir —</option>
                      {accounts
                        .filter((a) => a.id !== form.accountId)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.parentId ? `↳ ${a.name} (${accountName(a.parentId)})` : a.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className={label} htmlFor={`${uid}-13`}>
                    Libellé {form.mode !== "transfer" && <span className="text-red-200">*</span>}
                  </label>
                  <input id={`${uid}-13`}
                    type="text"
                    placeholder={form.mode === "transfer" ? "Virement (facultatif)" : "Ex : Loyer, Anniversaire Léa"}
                    value={form.label}
                    onChange={(e) => setForm({ ...form, label: e.target.value })}
                    className={input}
                  />
                </div>
                <div>
                  <label className={label} htmlFor={`${uid}-14`}>{form.income && form.salary ? "Net (€)" : "Montant (€)"}</label>
                  <input id={`${uid}-14`}
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                    className={input}
                  />
                </div>
                {form.mode !== "transfer" &&
                  salaryFields(
                  "a",
                  form.income,
                  form.salary,
                  form.gross,
                  form.amount,
                  (v) => setForm({ ...form, salary: v }),
                  (v) => setForm({ ...form, gross: v })
                )}
                <div>
                  <label className={label} htmlFor={`${uid}-15`}>{form.mode === "recurring" ? "Première échéance" : "Date"}</label>
                  <input id={`${uid}-15`}
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className={input}
                  />
                </div>
                {form.mode !== "transfer" && envelopeSelect("a", form.envelopeId, (v) => setForm({ ...form, envelopeId: v }))}
                {form.mode === "recurring" && (
                  <>
                    <div>
                      <label className={label} htmlFor={`${uid}-16`}>Fréquence</label>
                      <select id={`${uid}-16`}
                        value={form.frequency}
                        onChange={(e) => setForm({ ...form, frequency: e.target.value as Frequency })}
                        className={input}
                      >
                        {Object.entries(FREQ).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={label} htmlFor={`${uid}-17`}>Fin (optionnel)</label>
                      <input id={`${uid}-17`}
                        type="date"
                        value={form.endDate}
                        onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                        className={input}
                      />
                    </div>
                  </>
                )}
              </div>
              {form.mode !== "planned" && form.date <= today() && (
                <p className="text-yellow-400 text-xs mb-3">
                  ⚠️ Une date passée ou du jour est validée tout de suite et modifie le solde du compte
                  {form.mode === "recurring" ? " (toutes les échéances échues sont rattrapées)" : ""}.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={handleSave}
                  disabled={!formOk(form)}
                  className="bg-green-700 text-white px-4 py-2 rounded hover:bg-green-800 disabled:opacity-50"
                >
                  ✅ Enregistrer
                </button>
                <button onClick={() => setForm(null)} className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600">
                  ✖️ Annuler
                </button>
              </div>
            </div>
          )}

          {selectedHousehold && (
            <div className="flex gap-2 mb-4">
              {([["upcoming", "À venir"], ["history", "Historique"], ["recurring", "Récurrentes"]] as const).map(([k, v]) => (
                <button
                  key={k}
                  aria-pressed={tab === k}
                  onClick={() => {
                    setTab(k);
                    setSortOrder(k === "upcoming" ? "asc" : "desc"); // À venir : le plus proche d'abord ; Historique : le plus récent
                  }}
                  className={`px-3 py-1 rounded ${tab === k ? "bg-blue-600 text-white" : "bg-[var(--bg-700)] text-gray-300"}`}
                >
                  {v}
                </button>
              ))}
            </div>
          )}

          {selectedHousehold && (
            <CollapsibleFilters
              activeCount={[q, accFilter, envFilter, dirFilter !== "all"].filter(Boolean).length}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                <div>
                  <label className={label} htmlFor={`${uid}-18`}>Rechercher</label>
                  <input id={`${uid}-18`}
                    type="search"
                    placeholder="Libellé, compte, montant…"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    className={input}
                  />
                </div>
                <div>
                  <label className={label} htmlFor={`${uid}-19`}>Compte / livret</label>
                  <select id={`${uid}-19`} value={accFilter} onChange={(e) => setAccFilter(e.target.value)} className={input}>
                    <option value="">Tous</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.parentId ? `↳ ${a.name}` : a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label} htmlFor={`${uid}-20`}>Enveloppe</label>
                  <select id={`${uid}-20`} value={envFilter} onChange={(e) => setEnvFilter(e.target.value)} className={input}>
                    <option value="">Toutes</option>
                    <option value="none">Sans enveloppe</option>
                    {envelopes.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.icon} {e.name}
                      </option>
                    ))}
                  </select>
                </div>
                {tab !== "recurring" && (
                  <>
                    <div>
                      <label className={label} htmlFor={`${uid}-21`}>Sens</label>
                      <select id={`${uid}-21`}
                        value={dirFilter}
                        onChange={(e) => setDirFilter(e.target.value as typeof dirFilter)}
                        className={input}
                      >
                        <option value="all">Dépenses et revenus</option>
                        <option value="out">Dépenses</option>
                        <option value="in">Revenus</option>
                      </select>
                    </div>
                    <div>
                      <label className={label} htmlFor={`${uid}-22`}>Trier par</label>
                      <select id={`${uid}-22`} value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)} className={input}>
                        <option value="date">Date</option>
                        <option value="amount">Montant</option>
                        <option value="label">Libellé</option>
                      </select>
                    </div>
                    <div>
                      <label className={label} htmlFor={`${uid}-23`}>Ordre</label>
                      <select id={`${uid}-23`}
                        value={sortOrder}
                        onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}
                        className={input}
                      >
                        <option value="asc">Croissant</option>
                        <option value="desc">Décroissant</option>
                      </select>
                    </div>
                    <div>
                      <label className={label} htmlFor={`${uid}-24`}>Regrouper par</label>
                      <select id={`${uid}-24`} value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className={input}>
                        <option value="none">Aucun</option>
                        <option value="month">Mois</option>
                        <option value="account">Compte / livret</option>
                        <option value="envelope">Enveloppe</option>
                        <option value="kind">Type (récurrent, ponctuel, correction)</option>
                      </select>
                    </div>
                  </>
                )}
              </div>
              {tab !== "recurring" && envelopes.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-600 pt-3">
                  <label htmlFor={`${uid}-bulk`} className="text-gray-300 text-sm">
                    Attribuer les {bulkList.length} opération(s) affichée(s) à :
                  </label>
                  <select
                    id={`${uid}-bulk`}
                    value={bulkEnv}
                    onChange={(e) => setBulkEnv(e.target.value)}
                    className="rounded bg-[var(--bg-900)] border border-[var(--bg-400)] text-white p-1"
                  >
                    <option value="">— Choisir —</option>
                    <option value="none">Aucune enveloppe</option>
                    {envelopes.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.icon} {e.name}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={!bulkEnv || bulkList.length === 0}
                    onClick={() => {
                      const list = bulkList;
                      const target = bulkEnv === "none" ? null : bulkEnv;
                      const name = target ? envelopeOf(target)?.name : "aucune enveloppe";
                      if (!confirm(`Attribuer ${list.length} opération(s) à « ${name} » ?`)) return;
                      run(async () => {
                        await setTransactionsEnvelope(list.map((t) => t.id), target);
                        setBulkEnv("");
                      });
                    }}
                    className="bg-indigo-600 text-white px-3 py-1 rounded text-sm hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Appliquer
                  </button>
                </div>
              )}
              {filtersActive && (
                <button
                  onClick={() => {
                    setQ("");
                    setAccFilter("");
                    setEnvFilter("");
                    setDirFilter("all");
                  }}
                  className="mt-3 text-sm text-blue-300 hover:underline"
                >
                  ✖ Effacer les filtres
                </button>
              )}
            </CollapsibleFilters>
          )}

          {loading ? (
            <div role="status" className="text-center py-10 text-gray-300">Chargement…</div>
          ) : (
            <div className="space-y-3">
              {tab === "upcoming" && (
                <>
                  {upcoming.length > 0 && (
                    <p className="text-gray-300 text-sm">Total prévu : {amountCell(upcomingTotal)}</p>
                  )}
                  {upcoming.length === 0 && (
                    <p className="text-gray-300 text-center py-6">{filtersActive ? "Aucun résultat" : "Rien de prévu"}</p>
                  )}
                  {upcoming.map((t) =>
                    row(
                      t,
                      <>
                        {/* noter l'opération comme passée (payée / reçue) : elle entre dans le solde.
                            Les échéances récurrentes se notent aussi toutes seules à leur date. */}
                        <button
                          onClick={() => run(() => (t.transferId ? setTransferStatus(t.transferId, "done") : validateTransaction(t.id)))}
                          title="Noter comme passée : met à jour le solde du compte"
                          className="bg-green-700 text-white px-2 py-1 rounded text-sm hover:bg-green-800"
                        >
                          ✔ Passée
                        </button>
                        {quickEnvelope(t)}
                        {editBtn(t)}
                        {delBtn(t)}
                      </>
                    )
                  )}
                </>
              )}

              {tab === "history" && (
                <>
                  {history.length > 0 && (
                    <p className="text-gray-300 text-sm">
                      {history.length} opération(s) · net : {amountCell(historyTotal)}
                    </p>
                  )}
                  {history.length === 0 && (
                    <p className="text-gray-300 text-center py-6">{filtersActive ? "Aucun résultat" : "Aucun mouvement"}</p>
                  )}
                  {history.map((t) =>
                    row(
                      t,
                      <>
                        {canUndo(t) && undoBtn(t)}
                        {quickEnvelope(t)}
                        {editBtn(t)}
                        {delBtn(t)}
                      </>
                    )
                  )}
                </>
              )}

              {tab === "recurring" && (
                <>
                  {recurringView.length === 0 && (
                    <p className="text-gray-300 text-center py-6">{filtersActive ? "Aucun résultat" : "Aucune récurrence"}</p>
                  )}
                  {recurringView.map((r) => {
                    const ended = !!r.endDate && r.nextDate > r.endDate; // plus d'échéance à générer
                    return (
                      <div key={r.id} className="bg-[var(--bg-700)] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-white font-medium">
                            {r.label} <EnvelopeChip envelope={envelopeOf(r.envelopeId)} />
                            {ended && <span className="ml-2 text-xs text-gray-300">⏹ terminée</span>}
                          </p>
                          <p className="text-gray-300 text-xs">
                            {FREQ[r.frequency]}
                            {!ended && ` · prochaine : ${day(r.nextDate)}`}
                            {r.endDate && ` · jusqu'au ${day(r.endDate)}`} · {accountName(r.accountId)}
                          </p>
                          {grossLine(r.gross, r.amount)}
                        </div>
                        <div className="flex items-center gap-3">
                          {amountCell(r.amount)}
                          <button
                            onClick={() => setStopping({ id: r.id, date: r.endDate ?? today() })}
                            title="Fixer la dernière échéance (ex : déménagement)"
                            className="bg-yellow-700 text-white px-2 py-1 rounded text-sm hover:bg-yellow-800"
                          >
                            ⏹ {r.endDate ? "Changer la fin" : "Arrêter"}
                          </button>
                          <button
                            onClick={() =>
                              confirm(`Supprimer "${r.label}" et ses échéances à venir ?`) && run(() => deleteRecurring(r.id))
                            }
                            aria-label={`Supprimer ${r.label}`}
                            className="p-1 text-red-200 hover:text-white"
                          >
                            🗑️
                          </button>
                        </div>

                        {stopping?.id === r.id && (
                          <div className="w-full border-t border-gray-600 pt-3">
                            <label htmlFor={`${uid}-stop`} className={label}>Dernière échéance (incluse)</label>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                id={`${uid}-stop`}
                                type="date"
                                value={stopping.date}
                                onChange={(e) => setStopping({ id: r.id, date: e.target.value })}
                                className="px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                              />
                              <button
                                disabled={!stopping.date}
                                onClick={() =>
                                  run(async () => {
                                    await stopRecurring(r.id, stopping.date);
                                    setStopping(null);
                                  })
                                }
                                className="bg-green-700 text-white px-3 py-2 rounded hover:bg-green-800 disabled:opacity-50"
                              >
                                ✅ Arrêter à cette date
                              </button>
                              <button onClick={() => setStopping(null)} className="bg-gray-500 text-white px-3 py-2 rounded hover:bg-gray-600">
                                ✖️ Annuler
                              </button>
                            </div>
                            <p className="text-gray-300 text-xs mt-2">
                              Les échéances prévues après cette date sont supprimées ; l'historique est conservé.
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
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

export default Transactions;
