// Auto-vérification de computePlacement (pas de lanceur de tests dans le projet).
// Lancer : npx esbuild src/lib/placement.check.ts --bundle --platform=node | node
import { computePlacement, monthlyRecurring } from "./placement";
import type { BankAccount } from "../services/bankAccountsService";
import type { Recurring } from "../services/transactionsService";

let n = 0;
const same = (got: number, want: number, what: string) => {
  n++;
  if (Math.abs(got - want) > 1e-9) throw new Error(`${what} : obtenu ${got}, attendu ${want}`);
};

const acc = (o: Partial<BankAccount>): BankAccount => ({
  id: "x",
  household: "h",
  parentId: null,
  name: "x",
  bank: "",
  balance: 0,
  kind: "savings",
  interestRate: null,
  ceiling: null,
  updatedAt: "",
  position: 0,
  ...o,
});

// 1. épargne plafonnée : le meilleur taux est rempli en premier, le reste va au suivant
{
  const compte = acc({ id: "c", kind: "checking", balance: 5000 });
  const a = acc({ id: "a", balance: 500, interestRate: 3, ceiling: 2000 });
  const b = acc({ id: "b", balance: 0, interestRate: 2.5, ceiling: 1500 });
  const p = computePlacement(compte, [b, a], 1000);
  same(p.fromAccount, 4000, "1 prélevé");
  same(p.pool, 4500, "1 pool");
  same(p.lines.find((l) => l.account.id === "a")!.target, 2000, "1 livret 3 %");
  same(p.lines.find((l) => l.account.id === "b")!.target, 1500, "1 livret 2,5 %");
  same(p.leftover, 1000, "1 reste");
  same(p.accountTarget, 2000, "1 compte"); // réserve 1000 + reste 1000
  same(p.gainBefore, 15, "1 gain avant");
  same(p.gainAfter, 97.5, "1 gain après");
}

// 2. crédit renouvelable à 19 % : on le rembourse avant d'épargner à 3 %
{
  const compte = acc({ id: "c", kind: "checking", balance: 2000 });
  const credit = acc({ id: "r", kind: "revolving", balance: -800, interestRate: 19, ceiling: 3000 });
  const livret = acc({ id: "s", balance: 0, interestRate: 3 });
  const p = computePlacement(compte, [livret, credit], 500);
  const r = p.lines.find((l) => l.account.id === "r")!;
  same(r.target, 0, "2 dû après");
  same(r.move, -800, "2 remboursement");
  same(p.lines.find((l) => l.account.id === "s")!.target, 700, "2 épargne");
  same(p.gainBefore, -152, "2 avant");
  same(p.gainAfter, 21, "2 après");
}

// 3. crédit à taux promo 1 % < épargne 3 % (sans plafond) : l'épargne prend tout, le crédit rien
{
  const compte = acc({ id: "c", kind: "checking", balance: 1000 });
  const credit = acc({ id: "r", kind: "revolving", balance: -400, interestRate: 1 });
  const livret = acc({ id: "s", interestRate: 3 });
  const p = computePlacement(compte, [credit, livret], 0);
  same(p.lines.find((l) => l.account.id === "r")!.move, 0, "3 crédit inchangé");
  same(p.lines.find((l) => l.account.id === "s")!.target, 1000, "3 épargne");
}

// 4. taux non renseigné, carte, réserve > solde : rien à placer, rien de cassé
{
  const compte = acc({ id: "c", kind: "checking", balance: 300 });
  const sansTaux = acc({ id: "s", balance: 900 });
  const carte = acc({ id: "k", kind: "card", balance: 50 });
  const p = computePlacement(compte, [sansTaux, carte], 1000);
  same(p.lines.length, 0, "4 aucune ligne");
  same(p.skipped.length, 2, "4 ignorés");
  same(p.fromAccount, 0, "4 prélevé");
  same(p.accountTarget, 300, "4 compte inchangé");
}

// 5. réserve pour les dépenses récurrentes : ramenées au mois, règles terminées et revenus ignorés
{
  const rule = (o: Partial<Recurring>): Recurring => ({
    id: "r",
    household: "h",
    accountId: "c",
    label: "x",
    amount: -100,
    gross: null,
    envelopeId: null,
    frequency: "monthly",
    nextDate: "2026-12-01",
    endDate: null,
    ...o,
  });
  const rules = [
    rule({ label: "Loyer", amount: -600 }),
    rule({ label: "Hebdo", amount: -10, frequency: "weekly" }), // 10 × 52/12
    rule({ label: "Assurance", amount: -120, frequency: "yearly" }), // 120 / 12
    rule({ label: "Salaire", amount: 2000 }), // revenu : ignoré
    rule({ label: "Fini", amount: -50, endDate: "2026-11-30" }), // terminée : ignorée
    rule({ label: "Fin à venir", amount: -20, endDate: "2027-01-31" }), // encore active
    rule({ label: "Autre compte", amount: -999, accountId: "z" }), // hors compte
  ];
  const r = monthlyRecurring(rules, new Set(["c"]), "2026-12-09");
  same(r.items.length, 4, "5 règles retenues");
  same(r.total, 600 + (10 * 52) / 12 + 10 + 20, "5 total mensuel");
}

console.log(`placement : ${n} vérifications OK`);
