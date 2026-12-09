import { useId } from "react";

type Props = {
  legend: string;
  value: "counted" | "other";
  onChange: (v: "counted" | "other") => void;
  countedLabel: string; // ex. « Un achat de +5 »
  otherLabel: string; // ex. « Une correction (non comptée) »
  hint?: string;
};

// Question posée à chaque changement de quantité : est-ce un vrai mouvement (achat / utilisation, compté dans le
// suivi mensuel) ou un ajustement (correction, stock de départ) qui ne doit pas être compté ?
export default function MovementKindChoice({ legend, value, onChange, countedLabel, otherLabel, hint }: Props) {
  const name = useId();
  const option = (v: "counted" | "other", text: string) => (
    <label className="flex items-center gap-2 text-white text-sm py-1">
      <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
      {text}
    </label>
  );
  return (
    <fieldset className="mb-4 rounded border border-[var(--bg-400)] p-3">
      <legend className="px-1 text-gray-300 text-sm">{legend}</legend>
      {option("counted", countedLabel)}
      {option("other", otherLabel)}
      {hint && <p className="text-gray-300 text-xs mt-1">{hint}</p>}
    </fieldset>
  );
}
