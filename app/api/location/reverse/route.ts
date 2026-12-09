import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getGoogleMapsServerKey, parseGoogleAddressComponents } from "@/lib/google-maps";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const lat = searchParams.get("lat");
    const lon = searchParams.get("lon");
    const requestedLang = searchParams.get("lang")?.toLowerCase();
    const cookieLang = req.cookies.get("googtrans")?.value?.includes("bg") ? "bg" : "en";
    const lang = requestedLang === "bg" || cookieLang === "bg" ? "bg" : "en";

    if (!lat || !lon) {
      return apiError("INVALID_PARAMS", "Both 'lat' and 'lon' query parameters are required", 400);
    }

    const apiKey = getGoogleMapsServerKey();
    if (!apiKey) {
      return apiError(
        "GOOGLE_MAPS_KEY_MISSING",
        "Google Maps API key is not configured yet.",
        503
      );
    }

    const geocodeUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    geocodeUrl.searchParams.set("latlng", `${lat},${lon}`);
    geocodeUrl.searchParams.set("language", lang);
    geocodeUrl.searchParams.set("key", apiKey);

    const res = await fetch(geocodeUrl.toString(), { cache: "no-store" });
    if (!res.ok) {
      return apiError("LOCATION_SERVICE_ERROR", "Could not determine location from coordinates", 502);
    }

    const data = await res.json();
    const firstResult = data?.results?.[0];
    if (!firstResult) {
      return apiError("LOCATION_NOT_FOUND", "No address found for these coordinates", 404);
    }

    const parsed = parseGoogleAddressComponents(firstResult.address_components || []);
    const conciseArea = parsed.area || [parsed.city, parsed.country].filter(Boolean).join(", ");

    return apiSuccess({
      area: conciseArea || parsed.city,
      city: parsed.city,
      state: parsed.state,
      street: parsed.street,
      houseNumber: parsed.houseNumber,
      building: parsed.building,
      postalCode: parsed.postalCode,
      country: parsed.country,
      displayName: firstResult.formatted_address || conciseArea,
      latitude: parseFloat(lat),
      longitude: parseFloat(lon),
    });
  } catch (err: any) {
    console.error("[GET /api/location/reverse] Error:", err);
    return apiError("INTERNAL_ERROR", "Failed to reverse geocode location", 500);
  }
}
