import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getGoogleMapsServerKey, parseGoogleAddressComponents } from "@/lib/google-maps";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const query = searchParams.get("q")?.trim();
    const requestedLang = searchParams.get("lang")?.toLowerCase();
    const cookieLang = req.cookies.get("googtrans")?.value?.includes("bg") ? "bg" : "en";
    const lang = requestedLang === "bg" || cookieLang === "bg" ? "bg" : "en";

    if (!query || query.length < 2) {
      return apiSuccess([]);
    }

    const apiKey = getGoogleMapsServerKey();
    if (!apiKey) {
      return apiError(
        "GOOGLE_MAPS_KEY_MISSING",
        "Google Maps API key is not configured yet.",
        503
      );
    }

    const payload: Record<string, any> = {
      input: query,
      languageCode: lang,
    };

    const countryFilter = searchParams.get("country")?.trim().toLowerCase();
    if (countryFilter && /^[a-z]{2}$/.test(countryFilter)) {
      payload.includedRegionCodes = [countryFilter.toUpperCase()];
    }

    const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error("[GET /api/location/autocomplete] Places (New) error:", res.status, errText);
      return apiError("LOCATION_SERVICE_ERROR", "Google Places API request failed.", 502);
    }

    const json = await res.json();
    const suggestionsRaw = (json.suggestions || [])
      .map((s: any) => s.placePrediction)
      .filter(Boolean)
      .slice(0, 6);

    const detailsList = await Promise.all(
      suggestionsRaw.map(async (pred: any) => {
        const placeId = pred.placeId;
        const fallbackText = pred.text?.text || "";
        if (!placeId) {
          return { id: fallbackText, displayName: fallbackText };
        }

        try {
          const detailRes = await fetch(
            `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=${encodeURIComponent(lang)}`,
            {
              headers: {
                "X-Goog-Api-Key": apiKey,
                "X-Goog-FieldMask": "id,displayName,formattedAddress,location,addressComponents",
              },
              next: { revalidate: 300 },
            }
          );

          const detail = detailRes.ok ? await detailRes.json() : null;
          const parsed = parseGoogleAddressComponents(detail?.addressComponents || []);
          const placeName = (detail?.displayName?.text || "").trim();
          const formattedAddr = (detail?.formattedAddress || "").trim();
          const combinedDisplayName =
            placeName && formattedAddr && !formattedAddr.toLowerCase().startsWith(placeName.toLowerCase())
              ? `${placeName}, ${formattedAddr}`
              : formattedAddr || placeName || fallbackText;

          return {
            id: placeId,
            placeName,
            displayName: combinedDisplayName,
            area: parsed.area,
            city: parsed.city,
            state: parsed.state,
            street: parsed.street,
            houseNumber: parsed.houseNumber,
            building: parsed.building,
            postalCode: parsed.postalCode,
            country: parsed.country,
            latitude: detail?.location?.latitude,
            longitude: detail?.location?.longitude,
          };
        } catch {
          return {
            id: placeId,
            displayName: fallbackText,
          };
        }
      })
    );

    return apiSuccess(detailsList);
  } catch (err: any) {
    console.error("[GET /api/location/autocomplete] Error:", err);
    return apiError("INTERNAL_ERROR", "Failed to fetch location suggestions", 500);
  }
}
