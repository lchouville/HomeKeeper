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
  productName: string;
  ean: string;
  unit: string;
};

type Row = {
  household: string;
  product: string;
  qty_needed: number | string;
  qty_available: number | string;
  updated_at: string;
  products: { name: string; ean: string | null; unit: string | null } | null;
};

export async function getStocks(householdId: string): Promise<StockWithProduct[]> {
  const { data, error } = await supabase
    .from("stocks")
    .select("household, product, qty_needed, qty_available, updated_at, products(name, ean, unit)")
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
    ean: r.products?.ean ?? "",
    unit: r.products?.unit ?? "",
  }));
}

export async function addStock(
  s: Pick<Stock, "householdId" | "productId" | "qty_needed" | "qty_in_stock">
): Promise<void> {
  const { error } = await supabase.from("stocks").insert({
    household: s.householdId,
    product: s.productId,
    qty_needed: s.qty_needed,
    qty_available: s.qty_in_stock,
  });

  if (error) {
    console.error("Erreur ajout au stock:", error);
    // 23505 = ce produit est déjà dans le stock du foyer
    throw new Error(
      error.code === "23505" ? "Ce produit est déjà dans le stock de ce foyer" : "Impossible d'ajouter le produit au stock"
    );
  }
}

// La date de mise à jour est posée par la base (trigger), pas par le client
export async function updateStock(
  s: Pick<Stock, "householdId" | "productId" | "qty_needed" | "qty_in_stock">
): Promise<void> {
  const { error } = await supabase
    .from("stocks")
    .update({ qty_available: s.qty_in_stock, qty_needed: s.qty_needed })
    .eq("household", s.householdId)
    .eq("product", s.productId);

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
