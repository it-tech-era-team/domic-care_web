/**
 * Location & Cyrillic/Bulgarian Language Resolution Helpers
 * Ensures Bulgarian (bg) & Cyrillic address queries return localized Bulgarian
 * suggestions smoothly without breaking Latin or worldwide fallback queries.
 */

const CYRILLIC_REGEX = /[\u0400-\u04FF]/;

export function containsCyrillic(text: string): boolean {
  return CYRILLIC_REGEX.test(text || "");
}

export interface ResolvedLocationParams {
  languageCode: "bg" | "en";
  regionCode?: string;
  includedRegionCodes?: string[];
  hasCyrillic: boolean;
}

export function resolveLocationSearchParams(input: {
  query?: string;
  requestedLang?: string | null;
  cookieLang?: string | null;
  countryFilter?: string | null;
}): ResolvedLocationParams {
  const query = (input.query || "").trim();
  const hasCyrillic = containsCyrillic(query);
  const reqLang = (input.requestedLang || "").trim().toLowerCase();
  const cookieBg = (input.cookieLang || "").toLowerCase().includes("bg");

  // Use Bulgarian when explicitly requested, active in cookie, OR user typed Cyrillic script
  const languageCode: "bg" | "en" =
    reqLang === "bg" || cookieBg || hasCyrillic ? "bg" : "en";

  const cleanCountry = (input.countryFilter || "").trim().toLowerCase();
  const includedRegionCodes =
    cleanCountry && /^[a-z]{2}$/.test(cleanCountry)
      ? [cleanCountry.toUpperCase()]
      : undefined;

  // Bias (do not hard-restrict) towards Bulgaria when Bulgarian language/Cyrillic is active
  const regionCode = languageCode === "bg" ? "BG" : undefined;

  return {
    languageCode,
    regionCode,
    includedRegionCodes,
    hasCyrillic,
  };
}

export function buildPlacesAutocompletePayload(
  query: string,
  params: ResolvedLocationParams
): Record<string, any> {
  const payload: Record<string, any> = {
    input: query.trim(),
    languageCode: params.languageCode,
  };

  if (params.regionCode) {
    payload.regionCode = params.regionCode;
  }

  if (params.includedRegionCodes && params.includedRegionCodes.length > 0) {
    payload.includedRegionCodes = params.includedRegionCodes;
  }

  return payload;
}
