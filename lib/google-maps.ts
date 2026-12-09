export interface GoogleAddressComponent {
  long_name?: string;
  short_name?: string;
  longText?: string;
  shortText?: string;
  types: string[];
}

export interface ParsedGoogleAddress {
  area: string;
  city: string;
  state: string;
  street: string;
  houseNumber: string;
  building: string;
  postalCode: string;
  country: string;
}

export function getGoogleMapsServerKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    ""
  ).trim();
}

export function parseGoogleAddressComponents(
  components: GoogleAddressComponent[] = []
): ParsedGoogleAddress {
  const find = (...types: string[]) => {
    for (const type of types) {
      const match = components.find((c) => c.types.includes(type));
      const val = match?.long_name || match?.longText;
      if (val) return val;
    }
    return "";
  };

  const houseNumber = find("street_number");
  const route = find("route");
  const area = find(
    "sublocality_level_1",
    "sublocality",
    "neighborhood",
    "administrative_area_level_3"
  );
  const city = find("locality", "postal_town", "administrative_area_level_2");
  const state = find("administrative_area_level_1");
  const country = find("country");
  const postalCode = find("postal_code");
  const building = find("premise", "subpremise", "establishment");
  const street = [route, houseNumber].filter(Boolean).join(" ").trim();

  return {
    area,
    city,
    state,
    street,
    houseNumber,
    building,
    postalCode,
    country,
  };
}

export async function geocodeAddressWithGoogle(
  query: string
): Promise<{ lat: number; lon: number } | null> {
  const key = getGoogleMapsServerKey();
  if (!key || query.trim().length < 2) return null;

  try {
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.searchParams.set("address", query.trim());
    url.searchParams.set("key", key);
    const res = await fetch(url.toString());
    if (!res.ok) return null;
    const json = await res.json();
    const loc = json?.results?.[0]?.geometry?.location;
    if (typeof loc?.lat === "number" && typeof loc?.lng === "number") {
      return { lat: loc.lat, lon: loc.lng };
    }
  } catch {}
  return null;
}
