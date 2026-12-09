/**
 * Structured address formatting and parsing utilities for DomicCare.
 * Keeps full compatibility with single-string DB columns (bookings.location, caregiver_profiles.address)
 * while allowing users to input street/house number, building/block, floor, and apartment/unit.
 */

export interface StructuredAddressParts {
  baseAddress: string;
  area?: string;
  streetNumber?: string;
  building?: string;
  floor?: string;
  apartment?: string;
  street?: string;
  city?: string;
  region?: string;
  country?: string;
}

/**
 * Formats a base address plus optional structured details into a clean human-readable address string.
 * Avoids duplicating streetNumber if it is already present in baseAddress.
 */
export function formatStructuredAddress({
  baseAddress,
  area,
  streetNumber,
  building,
  floor,
  apartment,
}: StructuredAddressParts): string {
  const cleanBase = (baseAddress || "").trim();
  const cleanArea = (area || "").trim();
  const cleanStreetNo = (streetNumber || "").trim();
  const cleanBuilding = (building || "").trim();
  const cleanFloor = (floor || "").trim();
  const cleanApartment = (apartment || "").trim();

  const detailSegments: string[] = [];

  if (cleanArea) {
    detailSegments.push(/^area[:\s]/i.test(cleanArea) ? cleanArea : `Area ${cleanArea}`);
  }

  // Only append street/house number if not already contained in the base address
  if (cleanStreetNo) {
    const escapedNo = cleanStreetNo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const alreadyInBase = new RegExp(`(^|[\\s,#-])${escapedNo}($|[\\s,])`, "i").test(cleanBase);
    if (!alreadyInBase) {
      detailSegments.push(`No. ${cleanStreetNo}`);
    }
  }

  if (cleanBuilding) {
    detailSegments.push(/^bldg\.?|^building|^bl\.?|^block/i.test(cleanBuilding) ? cleanBuilding : `Bldg ${cleanBuilding}`);
  }
  if (cleanFloor) {
    detailSegments.push(/^fl\.?|^floor/i.test(cleanFloor) ? cleanFloor : `Floor ${cleanFloor}`);
  }
  if (cleanApartment) {
    detailSegments.push(/^apt\.?|^apartment|^unit|^suite/i.test(cleanApartment) ? cleanApartment : `Apt ${cleanApartment}`);
  }

  if (!cleanBase) {
    return detailSegments.join(", ");
  }

  if (detailSegments.length === 0) {
    return cleanBase;
  }

  return `${cleanBase}, ${detailSegments.join(", ")}`;
}

/**
 * Extracts previously formatted structured details from a saved address string so edit forms
 * can pre-populate Street No., Building, Floor, and Apartment fields without duplicating them.
 */
export function parseStructuredAddress(fullAddress: string | null | undefined): StructuredAddressParts {
  const raw = (fullAddress || "").trim();
  if (!raw) {
    return { baseAddress: "", area: "", streetNumber: "", building: "", floor: "", apartment: "" };
  }

  const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
  const baseParts: string[] = [];
  let area = "";
  let streetNumber = "";
  let building = "";
  let floor = "";
  let apartment = "";

  for (const part of parts) {
    const areaMatch = part.match(/^Area[:\s]+(.+)$/i);
    if (areaMatch && !area) {
      area = areaMatch[1].trim();
      continue;
    }
    const noMatch = part.match(/^No\.\s*(.+)$/i);
    if (noMatch && !streetNumber) {
      streetNumber = noMatch[1].trim();
      continue;
    }
    const bldgMatch = part.match(/^(?:Bldg\.?|Building|Block|Bl\.?)\s+(.+)$/i);
    if (bldgMatch && !building) {
      building = bldgMatch[1].trim();
      continue;
    }
    const floorMatch = part.match(/^(?:Floor|Fl\.?)\s+(.+)$/i);
    if (floorMatch && !floor) {
      floor = floorMatch[1].trim();
      continue;
    }
    const aptMatch = part.match(/^(?:Apt\.?|Apartment|Unit|Suite)\s+(.+)$/i);
    if (aptMatch && !apartment) {
      apartment = aptMatch[1].trim();
      continue;
    }
    baseParts.push(part);
  }

  const baseAddress = baseParts.join(", ");

  // Derive geographic breakdown from baseParts (right-to-left: Country, Region/State, City, Street)
  const geoParts = baseParts.filter((p) => !/^\d{4,6}$/.test(p));
  let country = "";
  let region = "";
  let city = "";
  let street = "";

  if (geoParts.length >= 4) {
    country = geoParts[geoParts.length - 1];
    region = geoParts[geoParts.length - 2];
    city = geoParts[geoParts.length - 3];
    street = geoParts.slice(0, geoParts.length - 3).join(", ");
  } else if (geoParts.length === 3) {
    country = geoParts[2];
    region = geoParts[1];
    city = geoParts[0];
  } else if (geoParts.length === 2) {
    country = geoParts[1];
    city = geoParts[0];
  } else if (geoParts.length === 1) {
    street = geoParts[0];
  }

  return {
    baseAddress,
    area,
    streetNumber,
    building,
    floor,
    apartment,
    street,
    city,
    region,
    country,
  };
}
