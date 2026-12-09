// Auto-vérification de computeStockStats. Lancer : npx esbuild src/lib/stockStats.check.ts --bundle --platform=node | node
import { computeStockStats } from "./stockStats";
import type { StockMovement } from "../services/movementsService";

let n = 0;
const same = (got: number | null, want: number | null, what: string) => {
  n++;
  const ok = got === want || (got !== null && want !== null && Math.abs(got - want) < 1e-9);
  if (!ok) throw new Error(`${what} : obtenu ${got}, attendu ${want}`);
};

const mv = (productId: string, kind: StockMovement["kind"], delta: number, day: string, unitPrice: number | null = null): StockMovement => ({
  productId,
  productName: productId.toUpperCase(),
  kind,
  delta,
  unitPrice,
  createdAt: `${day}T12:00:00`, // heure locale
});

const dec = new Date(2026, 11, 1); // décembre 2026
const now = new Date(2026, 11, 15); // le 15 : 14 jours écoulés

// A : ouverture 10, +5 acheté à 2 € le 3, −3 utilisé le 5, −6 utilisé le 10 -> reste 6
// B : +2 acheté sans prix ; C : seulement une correction
const movements = [
  mv("a", "initial", 10, "2026-11-20", 2), // avant le mois : ignoré dans le mois, mais déjà dans le stock d'ouverture
  mv("a", "purchase", 5, "2026-12-03", 2),
  mv("a", "use", -3, "2026-12-05", 2),
  mv("a", "use", -6, "2026-12-10", 2),
  mv("b", "purchase", 2, "2026-12-04"),
  mv("c", "correction", -1, "2026-12-06"),
];
const stats = computeStockStats(movements, new Map([["a", 6], ["b", 2], ["c", 4]]), dec, now);
const get = (id: string) => stats.products.find((p) => p.productId === id)!;

same(get("a").purchases, 1, "A achats");
same(get("a").qtyBought, 5, "A quantité achetée");
same(get("a").cost, 10, "A coût");
same(get("a").used, 9, "A utilisé");
same(get("a").opening, 10, "A ouverture");
same(get("a").pctConsumed, 9 / 15, "A part consommée (9 sur 10 + 5)");
same(get("a").daysLeft, 6 / (9 / 14), "A jours restants");
same(get("b").cost, 0, "B coût sans prix");
same(get("b").missingPrice ? 1 : 0, 1, "B prix manquant");
same(get("c").purchases, 0, "C aucun achat");
same(get("c").used, 0, "C aucune utilisation (une correction ne compte pas)");
same(get("c").pctConsumed, null, "C pas de part consommée");
same(stats.totalCost, 10, "coût total du mois");
same(stats.purchaseEvents, 2, "achats du mois");
same(stats.productsWithoutPrice, 1, "produits sans prix");

// mois passé (novembre) : un achat en janvier ne doit pas être compté, mais bouge le stock d'ouverture
const nov = new Date(2026, 10, 1);
const later = computeStockStats(
  [mv("a", "purchase", 4, "2026-11-10", 1.5), mv("a", "use", -2, "2026-11-12", 1.5), mv("a", "purchase", 4, "2027-01-05", 1.5)],
  new Map([["a", 12]]),
  nov,
  new Date(2027, 0, 20)
);
same(later.products[0].qtyBought, 4, "novembre : achat de janvier exclu");
same(later.products[0].opening, 12 - (4 - 2 + 4), "novembre : ouverture = actuel − tout ce qui a bougé depuis");
same(later.products[0].daysLeft, null, "mois passé : pas de jours restants");
same(later.totalCost, 6, "novembre : coût");

console.log(`stockStats : ${n} vérifications OK`);
