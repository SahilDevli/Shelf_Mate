import { CLOTHING_SIZES } from "./memoryTypes.ts";

export interface SizeVariant {
  id: string;
  title: string;
  available?: boolean;
  options: { name: string; label: string }[];
}

export type SizeFallback =
  | { status: "preferred_available"; preferredSize: string; variant: SizeVariant }
  | {
      status: "alternative_available";
      preferredSize: string;
      /** Closest first; equal-distance sizes (e.g. S and L for M) are both listed. */
      alternatives: { size: string; variant: SizeVariant }[];
      requiresConfirmation: true;
    }
  | { status: "unavailable"; preferredSize: string }
  | { status: "no_size_data"; preferredSize: string };

const sizeOf = (v: SizeVariant): string | null => {
  const opt = v.options.find((o) => /size/i.test(o.name));
  const label = (opt?.label ?? "").trim().toUpperCase();
  return (CLOTHING_SIZES as readonly string[]).includes(label) ? label : null;
};

/** Only variants the store explicitly reports as available count as in stock. */
export function resolveSize(preferred: string, variants: readonly SizeVariant[]): SizeFallback {
  const pref = preferred.trim().toUpperCase();
  const prefIdx = (CLOTHING_SIZES as readonly string[]).indexOf(pref);
  const sized = variants.flatMap((v) => {
    const size = sizeOf(v);
    return size ? [{ size, variant: v }] : [];
  });
  if (prefIdx < 0 || sized.length === 0) return { status: "no_size_data", preferredSize: pref };

  const exact = sized.find((s) => s.size === pref && s.variant.available === true);
  if (exact) return { status: "preferred_available", preferredSize: pref, variant: exact.variant };

  const dist = (s: string) => Math.abs((CLOTHING_SIZES as readonly string[]).indexOf(s) - prefIdx);
  const alternatives = sized
    .filter((s) => s.size !== pref && s.variant.available === true)
    .sort((a, b) => dist(a.size) - dist(b.size));
  if (alternatives.length === 0) return { status: "unavailable", preferredSize: pref };

  const nearest = dist(alternatives[0]!.size);
  return {
    status: "alternative_available",
    preferredSize: pref,
    alternatives: alternatives.filter((a) => dist(a.size) === nearest),
    requiresConfirmation: true,
  };
}
