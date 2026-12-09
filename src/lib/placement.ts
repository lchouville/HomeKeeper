import type { BankAccount } from "../services/bankAccountsService";
import type { Recurring } from "../services/transactionsService";

// Aide au placement : répartit l'argent d'un compte entre ses livrets, du meilleur taux au moins bon,
// dans la limite des plafonds. Un crédit renouvelable utilisé compte comme un « placement » dont le
// rendement est son taux (les intérêts évités) et la capacité, le montant dû.
// Indicatif : ne tient compte ni de la fiscalité, ni de la disponibilité des fonds, ni des quinzaines.

export type PlacementLine = {
  account: BankAccount;
  rate: number; // % annuel
  current: number; // solde actuel (crédit : montant dû, positif)
  target: number; // solde conseillé (crédit : montant dû après remboursement)
  move: number; // target − current : > 0 à verser, < 0 à retirer (crédit : < 0 = à rembourser)
};

export type Placement = {
  lines: PlacementLine[];
  skipped: BankAccount[]; // livrets non optimisés : taux non renseigné ou nul, carte
  fromAccount: number; // somme prélevée sur le compte (au-dessus de la réserve)
  pool: number; // somme à répartir : prélèvement sur le compte + épargne déjà placée
  leftover: number; // reste qu'aucun livret ne peut absorber (plafonds atteints) : reste sur le compte
  accountTarget: number; // solde conseillé du compte
  gainBefore: number; // net annuel actuel (intérêts − coût des crédits) sur les livrets optimisés
  gainAfter: number;
};

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

const PER_MONTH = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 };

// Dépenses récurrentes (loyer, factures, abonnements…) ramenées au mois, pour les comptes donnés.
// Seules les règles encore actives comptent (pas de fin, ou fin à venir) ; les revenus sont ignorés.
export function monthlyRecurring(rules: Recurring[], accountIds: Set<string>, today: string) {
  const items = rules
    .filter((r) => r.amount < 0 && accountIds.has(r.accountId) && (!r.endDate || r.endDate >= today))
    .map((r) => ({ label: r.label, monthly: -r.amount * PER_MONTH[r.frequency] }));
  return { items, total: sum(items.map((i) => i.monthly)) };
}

export function computePlacement(account: BankAccount, livrets: BankAccount[], buffer: number): Placement {
  const rateOf = (a: BankAccount) => a.interestRate ?? 0;
  // optimisables : épargne avec un taux > 0, crédit renouvelable avec un montant dû et un taux > 0
  const candidates = livrets.filter(
    (a) => rateOf(a) > 0 && (a.kind === "savings" || (a.kind === "revolving" && a.balance < 0))
  );
  const skipped = livrets.filter((a) => !candidates.includes(a));

  const current = (a: BankAccount) => (a.kind === "revolving" ? -a.balance : Math.max(0, a.balance));
  const fromAccount = Math.max(0, account.balance - Math.max(0, buffer));
  const pool = fromAccount + sum(candidates.filter((a) => a.kind === "savings").map(current));

  // du meilleur taux au moins bon ; à taux égal, l'ordre d'affichage (sort stable)
  const sorted = [...candidates].sort((a, b) => rateOf(b) - rateOf(a));
  let remaining = pool;
  const alloc = new Map<string, number>();
  for (const a of sorted) {
    const capacity = a.kind === "revolving" ? current(a) : (a.ceiling ?? Infinity);
    const x = Math.min(capacity, remaining);
    alloc.set(a.id, x);
    remaining -= x;
  }

  const lines: PlacementLine[] = candidates.map((a) => {
    const placed = alloc.get(a.id) ?? 0;
    // crédit : l'allocation est un remboursement, le montant dû diminue
    const target = a.kind === "revolving" ? current(a) - placed : placed;
    return { account: a, rate: rateOf(a), current: current(a), target, move: target - current(a) };
  });

  const net = (get: (l: PlacementLine) => number) =>
    sum(lines.map((l) => (get(l) * l.rate * (l.account.kind === "revolving" ? -1 : 1)) / 100));

  return {
    lines,
    skipped,
    fromAccount,
    pool,
    leftover: remaining,
    accountTarget: account.balance - fromAccount + remaining,
    gainBefore: net((l) => l.current),
    gainAfter: net((l) => l.target),
  };
}
