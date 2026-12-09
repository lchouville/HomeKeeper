// src/services/stocksService.ts
import { supabase } from "../lib/supabase";

export type Stock = {
  householdId: string;
  productId: string;
  qty_needed: number; // seuil souhaité
  qty_in_stock: number;
  last_updated: string;
};

// Stock avec les informations du produit, lues en une seule requête (jointure)
export type StockWithProduct = Stock & {
  productName: string; // nom du catalogue (partagé entre foyers)
  customName: string | null; // titre propre à ce foyer, s'il en a donné un
  displayName: string; // ce qu'on affiche : le titre du foyer, sinon le nom du catalogue
  eans: string[]; // tous les codes-barres du produit
  unit: string;
  unitPrice: number | null; // prix d'une unité de stock, propre à ce foyer
};

type Row = {
  household: string;
  product: string;
  qty_needed: number | string;
  qty_available: number | string;
  updated_at: string;
  custom_name: string | null;
  unit_price: number | string | null;
  products: { name: string; unit: string | null; product_eans: { ean: string }[] | null } | null;
};

export async function getStocks(householdId: string): Promise<StockWithProduct[]> {
  const { data, error } = await supabase
    .from("stocks")
    .select("household, product, qty_needed, qty_available, updated_at, custom_name, unit_price, products(name, unit, product_eans(ean))")
    .eq("household", householdId)
    .returns<Row[]>();

  if (error) {
    console.error("Erreur récupération stocks:", error);
    throw new Error("Impossible de récupérer les stocks");
  }

  return (data ?? []).map((r) => ({
    householdId: r.household,
    productId: r.product,
    qty_needed: Number(r.qty_needed),
    qty_in_stock: Number(r.qty_available),
    last_updated: r.updated_at,
    productName: r.products?.name ?? "Produit inconnu",
    customName: r.custom_name,
    displayName: r.custom_name ?? r.products?.name ?? "Produit inconnu",
    eans: (r.products?.product_eans ?? []).map((e) => e.ean).sort(),
    unit: r.products?.unit ?? "",
    unitPrice: r.unit_price === null ? null : Number(r.unit_price),
  }));
}

// Ajoute au stock. `counted` : la quantité de départ est-elle un achat (comptée dans le suivi) ou un stock de départ ?
export async function addStock(
  s: Pick<Stock, "householdId" | "productId" | "qty_needed" | "qty_in_stock"> & {
    counted?: boolean;
    unitPrice?: number | null;
  }
): Promise<void> {
  const { error } = await supabase.rpc("add_stock_item", {
    p_household: s.householdId,
    p_product: s.productId,
    p_needed: s.qty_needed,
    p_qty: s.qty_in_stock,
    p_counted: s.counted ?? false,
    p_unit_price: s.unitPrice ?? null,
  });

  if (error) {
    console.error("Erreur ajout au stock:", error);
    // 23505 = ce produit est déjà dans le stock du foyer
    throw new Error(
      error.code === "23505" ? "Ce produit est déjà dans le stock de ce foyer" : "Impossible d'ajouter le produit au stock"
    );
  }
}

// Met à jour la ligne et journalise l'écart de quantité (achat si hausse, utilisation si baisse). `correction` :
// l'écart est un ajustement, non compté dans le suivi. La date de mise à jour est posée par la base (trigger).
export async function updateStock(
  s: Pick<Stock, "householdId" | "productId" | "qty_needed" | "qty_in_stock"> & {
    customName: string | null;
    unitPrice: number | null;
    correction?: boolean;
  }
): Promise<void> {
  const { error } = await supabase.rpc("update_stock_item", {
    p_household: s.householdId,
    p_product: s.productId,
    p_qty: s.qty_in_stock,
    p_needed: s.qty_needed,
    p_custom_name: s.customName,
    p_unit_price: s.unitPrice,
    p_correction: s.correction ?? false,
  });

  if (error) {
    console.error("Erreur mise à jour du stock:", error);
    throw new Error("Impossible de mettre à jour le stock");
  }
}

export async function deleteStock(s: Pick<Stock, "householdId" | "productId">): Promise<void> {
  const { error } = await supabase
    .from("stocks")
    .delete()
    .eq("product", s.productId)
    .eq("household", s.householdId);

  if (error) {
    console.error("Erreur suppression du stock:", error);
    throw new Error("Impossible de supprimer le produit du stock");
  }
}
