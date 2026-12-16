// Fork: the fork's own strings (`scripts/fork/i18n-generate.ts`) on top of upstream's catalog.
// Required on demand like upstream's catalogs; English is the source and has no entry.
const FORK_CATALOGS: Readonly<Record<string, () => Record<string, unknown>>> = {
  es: () => require("./fork/es.json"),
  zh: () => require("./fork/zh.json"),
  "pt-BR": () => require("./fork/pt-BR.json"),
  fr: () => require("./fork/fr.json"),
  de: () => require("./fork/de.json"),
  ja: () => require("./fork/ja.json"),
  ko: () => require("./fork/ko.json"),
  pl: () => require("./fork/pl.json"),
  ru: () => require("./fork/ru.json"),
  sv: () => require("./fork/sv.json"),
};

export function withForkTranslations(locale: string, upstream: unknown): unknown {
  const fork = FORK_CATALOGS[locale];
  return fork ? { ...(upstream as Record<string, unknown>), ...fork() } : upstream;
}
