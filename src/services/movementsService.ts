// src/services/movementsService.ts
import { supabase } from "../lib/supabase";

export type MovementKind = "purchase" | "use" | "correction" | "initial";

// Mouvement du journal de stock : ajout seulement, écrit par les fonctions add_stock_item / update_stock_item
export type StockMovement = {
  productId: string;
  productName: string; // nom du catalogue
  kind: MovementKind;
  delta: number; // + entrée, − sortie
  unitPrice: number | null; // prix en vigueur au moment du mouvement
  createdAt: string; // ISO
};

type Row = {
  product: string;
  kind: MovementKind;
  delta: number | string;
  unit_price: number | string | null;
  created_at: string;
  products: { name: string } | null;
};

// Tous les mouvements du foyer depuis `since` (inclus) jusqu'à maintenant
export async function getMovements(householdId: string, since: Date): Promise<StockMovement[]> {
  const { data, error } = await supabase
    .from("stock_movements")
    .select("product, kind, delta, unit_price, created_at, products(name)")
    .eq("household", householdId)
    .gte("created_at", since.toISOString())
    .order("created_at")
    .returns<Row[]>();

  if (error) {
    console.error("Erreur lecture des mouvements de stock:", error);
    throw new Error("Impossible de lire l'historique du stock");
  }

  return (data ?? []).map((r) => ({
    productId: r.product,
    productName: r.products?.name ?? "Produit inconnu",
    kind: r.kind,
    delta: Number(r.delta),
    unitPrice: r.unit_price === null ? null : Number(r.unit_price),
    createdAt: r.created_at,
  }));
}
