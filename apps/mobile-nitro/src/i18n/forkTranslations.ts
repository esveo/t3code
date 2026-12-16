// Fork: apps/mobile's fork strings (`scripts/fork/i18n-generate.ts`) on top of upstream's catalog.
// English is the source and has no entry.
const FORK_CATALOGS: Readonly<Record<string, () => Promise<{ readonly default: unknown }>>> = {
  es: () => import("../../../mobile/src/i18n/fork/es.json", { with: { type: "json" } }),
  zh: () => import("../../../mobile/src/i18n/fork/zh.json", { with: { type: "json" } }),
  "pt-BR": () => import("../../../mobile/src/i18n/fork/pt-BR.json", { with: { type: "json" } }),
  fr: () => import("../../../mobile/src/i18n/fork/fr.json", { with: { type: "json" } }),
  de: () => import("../../../mobile/src/i18n/fork/de.json", { with: { type: "json" } }),
  ja: () => import("../../../mobile/src/i18n/fork/ja.json", { with: { type: "json" } }),
  ko: () => import("../../../mobile/src/i18n/fork/ko.json", { with: { type: "json" } }),
  pl: () => import("../../../mobile/src/i18n/fork/pl.json", { with: { type: "json" } }),
  ru: () => import("../../../mobile/src/i18n/fork/ru.json", { with: { type: "json" } }),
  sv: () => import("../../../mobile/src/i18n/fork/sv.json", { with: { type: "json" } }),
};

export async function withForkTranslations(locale: string, upstream: unknown): Promise<unknown> {
  const fork = FORK_CATALOGS[locale];
  if (!fork) return upstream;
  return { ...(upstream as Record<string, unknown>), ...((await fork()).default as object) };
}
