// Auto-vérification de isValidEan. Lancer : npx esbuild src/lib/ean.check.ts --bundle --platform=node | node
import { isValidEan } from "./ean";

let n = 0;
const is = (code: string, want: boolean) => {
  n++;
  if (isValidEan(code) !== want) throw new Error(`${code} : attendu ${want}`);
};

is("3017620422003", true); // EAN-13 (pâte à tartiner)
is("4006381333931", true); // EAN-13 (surligneur)
is("96385074", true); // EAN-8
is("036000291452", true); // UPC-A (12)
is("3017620422004", false); // clé fausse
is("3017620422030", false); // chiffres permutés
is("301762042200", false); // longueur 12 mais clé fausse
is("30176204220", false); // 11 chiffres : longueur invalide
is("30176204220a3", false); // caractère non numérique
is("", false);

console.log(`ean : ${n} vérifications OK`);
