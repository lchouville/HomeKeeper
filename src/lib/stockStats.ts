import type { StockMovement } from "../services/movementsService";

// Statistiques d'un mois de stock à partir du journal des mouvements.
//  - achat (purchase) et utilisation (use) sont les seuls mouvements comptés ; les corrections et le stock de
//    départ ne comptent pas (mais ils bougent la quantité, donc ils entrent dans le calcul du stock d'ouverture).

export type ProductStat = {
  productId: string;
  name: string;
  purchases: number; // nombre d'achats dans le mois
  qtyBought: number;
  cost: number; // achats valorisés au prix en vigueur à l'époque (hors achats sans prix)
  missingPrice: boolean; // au moins un achat du mois sans prix
  used: number; // quantité utilisée dans le mois
  opening: number; // stock au début du mois
  pctConsumed: number | null; // part du stock disponible dans le mois (ouverture + entrées) qui a été utilisée, 0..1
  daysLeft: number | null; // jours de stock restants au rythme du mois (mois en cours seulement)
};

export type StockStats = {
  products: ProductStat[];
  totalCost: number;
  purchaseEvents: number;
  productsWithoutPrice: number;
};

const DAY = 86_400_000;

// movements : tous les mouvements depuis le début du mois (ou plus) jusqu'à maintenant
// currentQty : quantité en stock aujourd'hui par produit (absent = plus dans le stock = 0)
export function computeStockStats(
  movements: StockMovement[],
  currentQty: Map<string, number>,
  monthStart: Date,
  now: Date
): StockStats {
  const start = monthStart.getTime();
  const end = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1).getTime();
  const inCurrentMonth = now.getTime() >= start && now.getTime() < end;
  // jours écoulés du mois (au moins 1) : base du rythme d'utilisation
  const elapsedDays = Math.max(1, ((inCurrentMonth ? now.getTime() : end) - start) / DAY);

  const byProduct = new Map<string, StockMovement[]>();
  for (const m of movements) {
    if (new Date(m.createdAt).getTime() < start) continue;
    byProduct.set(m.productId, [...(byProduct.get(m.productId) ?? []), m]);
  }

  const products: ProductStat[] = [];
  for (const [productId, all] of byProduct) {
    const month = all.filter((m) => new Date(m.createdAt).getTime() < end);
    const purchases = month.filter((m) => m.kind === "purchase");
    const used = -month.filter((m) => m.kind === "use").reduce((s, m) => s + m.delta, 0);
    const current = currentQty.get(productId) ?? 0;
    // stock d'ouverture = stock actuel moins tout ce qui a bougé depuis le début du mois (mois suivants compris)
    const opening = current - all.reduce((s, m) => s + m.delta, 0);
    const entries = month.filter((m) => m.delta > 0).reduce((s, m) => s + m.delta, 0);
    const available = opening + entries;

    products.push({
      productId,
      name: all[0].productName,
      purchases: purchases.length,
      qtyBought: purchases.reduce((s, m) => s + m.delta, 0),
      cost: purchases.reduce((s, m) => s + (m.unitPrice === null ? 0 : m.delta * m.unitPrice), 0),
      missingPrice: purchases.some((m) => m.unitPrice === null),
      used,
      opening,
      pctConsumed: used > 0 && available > 0 ? Math.min(1, used / available) : null,
      daysLeft: inCurrentMonth && used > 0 && current > 0 ? current / (used / elapsedDays) : null,
    });
  }

  return {
    products,
    totalCost: products.reduce((s, p) => s + p.cost, 0),
    purchaseEvents: products.reduce((s, p) => s + p.purchases, 0),
    productsWithoutPrice: products.filter((p) => p.missingPrice).length,
  };
}
