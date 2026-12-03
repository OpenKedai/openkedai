/**
 * @openkedai/i18n
 *
 * Message catalogs for English, Malay and Simplified Chinese. Every user-facing
 * string goes through `t()`.
 */
export { en, type MessageKey, type ServerKey } from "./catalogs/en";
export {
  acceptLanguageTags,
  INTL_TAGS,
  isLocale,
  LOCALE_NAMES,
  LOCALES,
  type Locale,
  matchLocale,
} from "./locales";
export {
  bilingual,
  type Catalog,
  createTranslator,
  type Params,
  type Translate,
} from "./translate";
