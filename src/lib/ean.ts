// Contrôle d'un code-barres EAN/UPC (GS1) : longueur 8, 12, 13 ou 14 chiffres et clé de contrôle correcte.
// Attrape les fautes de frappe avant d'interroger la base ou de créer un produit.
export function isValidEan(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  // en partant de la droite, les chiffres pèsent 3, 1, 3, 1…
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}
