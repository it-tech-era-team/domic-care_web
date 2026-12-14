/**
 * App-First Deep Link Helpers (Universal Links / Android App Links / Custom Scheme -> Web Fallback)
 */

const DEFAULT_BASE_URL = "https://domiccare.com";
export const APP_CUSTOM_SCHEME = "domiccare";
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.domiccare&pcampaignid=web_share";

/**
 * Strictly sanitizes a redirect path to prevent open-redirect vulnerabilities.
 * Only allows internal paths starting with a single "/".
 */
export function sanitizeAppPath(rawPath: string | null | undefined, fallback = "/"): string {
  const trimmed = (rawPath || "").trim();
  if (!trimmed) return fallback;

  // Allow stripping full domiccare.com origin if caller passed a full URL
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (host === "domiccare.com" || host === "www.domiccare.com" || host === "localhost") {
        const internal = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        return internal.startsWith("/") && !internal.startsWith("//") ? internal : fallback;
      }
      return fallback;
    } catch {
      return fallback;
    }
  }

  // Reject protocol-relative ("//evil.com") or control characters
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || /[\r\n]/.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}

/**
 * Builds an App-First HTTPS link (https://domiccare.com/open-app?path=...)
 * that opens the DomicCare mobile app via Universal Links / App Links on mobile
 * and falls back smoothly to the web portal on desktop or when the app isn't installed.
 */
export function buildAppFirstEmailLink(
  targetPathOrUrl: string,
  baseUrl: string = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_BASE_URL
): string {
  const safeBase = (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const safePath = sanitizeAppPath(targetPathOrUrl, "/");
  return `${safeBase}/open-app?path=${encodeURIComponent(safePath)}`;
}

/**
 * Builds the custom scheme URI (domiccare://open?path=...) used by the /open-app bridge
 * as a fallback on mobile browsers when OS Universal Links / App Links do not auto-intercept.
 */
export function buildCustomSchemeUrl(targetPath: string): string {
  const safePath = sanitizeAppPath(targetPath, "/");
  return `${APP_CUSTOM_SCHEME}://open?path=${encodeURIComponent(safePath)}`;
}
