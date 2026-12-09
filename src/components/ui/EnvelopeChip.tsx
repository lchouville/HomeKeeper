import type { Envelope } from "../../services/envelopesService";

// Luminance relative WCAG d'une couleur #rrggbb
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// Texte noir ou blanc : celui qui offre le meilleur contraste sur la couleur choisie (≥ 4,5:1 quelle que soit la couleur)
const textOn = (hex: string) => {
  const l = luminance(hex);
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? "#000000" : "#ffffff";
};

// Pastille d'enveloppe : icône + nom sur la couleur de l'enveloppe
export default function EnvelopeChip({ envelope }: { envelope?: Pick<Envelope, "name" | "icon" | "color"> | null }) {
  if (!envelope) return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ backgroundColor: envelope.color, color: textOn(envelope.color) }}
    >
      <span aria-hidden="true">{envelope.icon}</span>
      {envelope.name}
    </span>
  );
}
