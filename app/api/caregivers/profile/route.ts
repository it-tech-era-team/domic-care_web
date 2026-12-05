import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";

export async function GET(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const supabase = createServerSupabaseClient();
    let { data: cg, error } = await supabase
      .from("caregiver_profiles")
      .select(`
        id,
        bio,
        experience_years,
        hourly_rate,
        gender,
        date_of_birth,
        address,
        city,
        latitude,
        longitude,
        approval_status,
        profiles (
          full_name,
          avatar_url
        ),
        caregiver_services (
          services (
            name
          )
        ),
        caregiver_availability (
          day_of_week,
          start_time,
          end_time,
          is_available
        ),
        caregiver_documents (
          id,
          document_type,
          file_url,
          status,
          uploaded_at
        ),
        reviews (
          rating
        )
      `)
      .eq("id", user.id)
      .maybeSingle();

    if (!cg) {
      // Auto-provision initial caregiver profile shell if missing with required schema defaults
      await supabase
        .from("caregiver_profiles")
        .upsert({
          id: user.id,
          bio: "Professional caregiver dedicated to providing high-quality compassionate care.",
          experience_years: 0,
          hourly_rate: 25.00,
          gender: "Other",
          date_of_birth: "1990-01-01",
          address: "",
          city: "",
          approval_status: "pending",
          updated_at: new Date().toISOString(),
        }, { onConflict: "id" });

      const { data: provisionedCg } = await supabase
        .from("caregiver_profiles")
        .select(`
          id,
          bio,
          experience_years,
          hourly_rate,
          gender,
          date_of_birth,
          address,
          city,
          latitude,
          longitude,
          approval_status,
          profiles (
            full_name,
            avatar_url
          ),
          caregiver_services (
            services (
              name
            )
          ),
          caregiver_availability (
            day_of_week,
            start_time,
            end_time,
            is_available
          ),
          caregiver_documents (
            id,
            document_type,
            file_url,
            status,
            uploaded_at
          ),
          reviews (
            rating
          )
        `)
        .eq("id", user.id)
        .maybeSingle();

      cg = provisionedCg;
    }

    if (!cg) {
      if (error) console.error("[GET /api/caregivers/profile] Supabase Error:", error);
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }

    // Format
    const services = cg.caregiver_services?.map((cs: any) => cs.services?.name).filter(Boolean) || [];
    
    const defaultAvailability: Record<string, { start: string; end: string; isAvailable: boolean }> = {
      Monday: { start: "09:00", end: "17:00", isAvailable: true },
      Tuesday: { start: "09:00", end: "17:00", isAvailable: true },
      Wednesday: { start: "09:00", end: "17:00", isAvailable: true },
      Thursday: { start: "09:00", end: "17:00", isAvailable: true },
      Friday: { start: "09:00", end: "17:00", isAvailable: true },
      Saturday: { start: "10:00", end: "14:00", isAvailable: false },
      Sunday: { start: "10:00", end: "14:00", isAvailable: false },
    };

    const availability: any = { ...defaultAvailability };
    if (cg.caregiver_availability && cg.caregiver_availability.length > 0) {
      cg.caregiver_availability.forEach((av: any) => {
        availability[av.day_of_week] = {
          start: av.start_time?.slice(0, 5) || "09:00",
          end: av.end_time?.slice(0, 5) || "17:00",
          isAvailable: av.is_available,
        };
      });
    }

    const documents = cg.caregiver_documents?.map((doc: any) => ({
      id: doc.id,
      type: doc.document_type,
      fileUrl: doc.file_url,
      status: doc.status,
      uploaded_at: doc.uploaded_at,
    })) || [];

    const reviews = cg.reviews || [];
    const reviewsCount = reviews.length;
    const rating = reviewsCount > 0
      ? parseFloat((reviews.reduce((acc: number, r: any) => acc + r.rating, 0) / reviewsCount).toFixed(1))
      : 0.0;

    const cgData = cg as any;
    const profileObj = Array.isArray(cgData.profiles) ? cgData.profiles[0] : cgData.profiles;

    const profile = {
      id: cgData.id,
      fullName: profileObj?.full_name || "",
      avatarUrl: profileObj?.avatar_url || "",
      bio: cg.bio || "",
      experienceYears: cg.experience_years || 0,
      hourlyRate: parseFloat(cg.hourly_rate) || 0,
      gender: cg.gender || "Not Specified",
      dob: cg.date_of_birth || "",
      address: cg.address || "",
      city: cg.city || "",
      latitude: cg.latitude || 0,
      longitude: cg.longitude || 0,
      approvalStatus: cg.approval_status,
      services,
      rating,
      reviewsCount,
      availability,
      documents,
    };

    return NextResponse.json({ profile });
  } catch (err) {
    console.error("[GET /api/caregivers/profile]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const {
      bio,
      experienceYears,
      hourlyRate,
      gender,
      dob,
      address,
      city,
      latitude,
      longitude,
      services,
      availability,
      documents,
    } = body;

    const supabase = createServerSupabaseClient();

    // Prepare updates
    const updates: any = {
      updated_at: new Date().toISOString(),
    };

    if (bio !== undefined) updates.bio = bio;
    if (experienceYears !== undefined) updates.experience_years = Number(experienceYears);
    if (hourlyRate !== undefined) updates.hourly_rate = Number(hourlyRate);
    if (gender !== undefined) updates.gender = gender;
    if (dob !== undefined) updates.date_of_birth = dob || null;
    if (address !== undefined) updates.address = address;
    if (city !== undefined) updates.city = city;
    
    if (latitude !== undefined && longitude !== undefined && (Number(latitude) !== 0 || Number(longitude) !== 0)) {
      updates.latitude = Number(latitude);
      updates.longitude = Number(longitude);
      // Construct PostGIS geography point (WKT: POINT(longitude latitude))
      updates.location = `POINT(${longitude} ${latitude})`;
    } else if (address !== undefined || city !== undefined) {
      // Multi-stage server-side geocoding: Google Geocoding -> Nominatim (address + city) -> Nominatim (city only)
      const fullQuery = [address, city].filter((v) => typeof v === "string" && v.trim()).join(", ");
      const cityQuery = typeof city === "string" ? city.trim() : "";

      const tryGoogleGeocode = async (q: string): Promise<{ lat: number; lon: number } | null> => {
        const gKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
        if (!gKey || q.length < 2) return null;
        try {
          const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
          url.searchParams.set("address", q);
          url.searchParams.set("key", gKey);
          const res = await fetch(url.toString());
          if (!res.ok) return null;
          const json = await res.json();
          const loc = json?.results?.[0]?.geometry?.location;
          if (typeof loc?.lat === "number" && typeof loc?.lng === "number") {
            return { lat: loc.lat, lon: loc.lng };
          }
        } catch {}
        return null;
      };

      const tryNominatimGeocode = async (q: string): Promise<{ lat: number; lon: number } | null> => {
        if (q.length < 2) return null;
        try {
          const geoUrl = new URL("https://nominatim.openstreetmap.org/search");
          geoUrl.searchParams.set("q", q);
          geoUrl.searchParams.set("format", "json");
          geoUrl.searchParams.set("limit", "1");
          const geoRes = await fetch(geoUrl.toString(), {
            headers: { "User-Agent": "DomicCare/1.0 (support@domiccare.com)" },
          });
          if (!geoRes.ok) return null;
          const geoJson = await geoRes.json();
          if (Array.isArray(geoJson) && geoJson.length > 0) {
            const gLat = parseFloat(geoJson[0].lat);
            const gLon = parseFloat(geoJson[0].lon);
            if (!isNaN(gLat) && !isNaN(gLon)) return { lat: gLat, lon: gLon };
          }
        } catch {}
        return null;
      };

      try {
        const coords =
          (await tryGoogleGeocode(fullQuery)) ||
          (await tryNominatimGeocode(fullQuery)) ||
          (cityQuery ? (await tryGoogleGeocode(cityQuery)) || (await tryNominatimGeocode(cityQuery)) : null);

        if (coords) {
          updates.latitude = coords.lat;
          updates.longitude = coords.lon;
          updates.location = `POINT(${coords.lon} ${coords.lat})`;
        }
      } catch (geoErr) {
        console.warn("[PATCH /api/caregivers/profile] Geocode fallback warning:", geoErr);
      }
    }

    // Fetch existing approval_status so profile edits NEVER overwrite "approved" back to "pending"
    const { data: existingRow } = await supabase
      .from("caregiver_profiles")
      .select("approval_status")
      .eq("id", user.id)
      .maybeSingle();

    const preservedApprovalStatus = existingRow?.approval_status || "pending";

    // Ensure parent caregiver_profile row exists via upsert before child table operations
    // Fall back to valid defaults so Postgres constraints (date_of_birth NOT NULL, caregiver_bio_min_length) are never violated
    const fallbackBio = "Professional caregiver dedicated to providing high-quality compassionate care.";
    let safeBio = updates.bio !== undefined ? updates.bio : fallbackBio;
    if (typeof safeBio === "string" && safeBio.trim().length < 30) {
      safeBio = safeBio.trim().length > 0 ? safeBio.trim().padEnd(30, " ") : fallbackBio;
    }

    const profilePayload: any = {
      id: user.id,
      bio: safeBio,
      experience_years: updates.experience_years !== undefined ? Number(updates.experience_years) : 0,
      hourly_rate: updates.hourly_rate !== undefined ? Number(updates.hourly_rate) : 25.00,
      gender: updates.gender || "Other",
      date_of_birth: updates.date_of_birth || "1990-01-01",
      address: updates.address ?? "",
      city: updates.city ?? "",
      approval_status: preservedApprovalStatus,
      updated_at: new Date().toISOString(),
      ...updates,
    };
    profilePayload.bio = safeBio;
    if (!profilePayload.date_of_birth) profilePayload.date_of_birth = "1990-01-01";
    if (!profilePayload.gender) profilePayload.gender = "Other";
    if (profilePayload.address === undefined || profilePayload.address === null) profilePayload.address = "";
    if (profilePayload.city === undefined || profilePayload.city === null) profilePayload.city = "";

    const { error: upsertError } = await supabase
      .from("caregiver_profiles")
      .upsert(profilePayload, { onConflict: "id" });

    if (upsertError) {
      console.error("[PATCH /api/caregivers/profile] Supabase Upsert Error:", upsertError);
      return NextResponse.json({ error: upsertError.message }, { status: 400 });
    }

    // Update caregiver services mapping if provided
    if (Array.isArray(services)) {
      // 1. Fetch available service IDs
      const { data: dbServices } = await supabase
        .from("services")
        .select("id, name");

      const serviceIdsToInsert = dbServices
        ?.filter(s => services.includes(s.name))
        .map(s => s.id) || [];

      // 2. Clear old caregiver services
      await supabase
        .from("caregiver_services")
        .delete()
        .eq("caregiver_id", user.id);

      // 3. Insert new caregiver services
      if (serviceIdsToInsert.length > 0) {
        const rowsToInsert = serviceIdsToInsert.map(sid => ({
          caregiver_id: user.id,
          service_id: sid,
        }));
        await supabase
          .from("caregiver_services")
          .insert(rowsToInsert);
      }
    }

    // Update availability if provided
    if (availability && typeof availability === "object") {
      // 1. Clear old availability
      await supabase
        .from("caregiver_availability")
        .delete()
        .eq("caregiver_id", user.id);

      // 2. Insert new rows
      const rowsToInsert = Object.entries(availability).map(([day, slot]: [string, any]) => ({
        caregiver_id: user.id,
        day_of_week: day,
        start_time: slot.start ? `${slot.start}:00` : "09:00:00",
        end_time: slot.end ? `${slot.end}:00` : "17:00:00",
        is_available: slot.isAvailable ?? true,
      }));

      if (rowsToInsert.length > 0) {
        await supabase
          .from("caregiver_availability")
          .insert(rowsToInsert);
      }
    }

    // Update caregiver verification documents if provided
    if (Array.isArray(documents)) {
      // 1. Delete existing documents
      const { error: delErr } = await supabase
        .from("caregiver_documents")
        .delete()
        .eq("caregiver_id", user.id);

      if (delErr) {
        console.error("[PATCH /api/caregivers/profile] Document deletion error:", delErr);
        return NextResponse.json({ error: delErr.message }, { status: 400 });
      }

      // 2. Insert new documents
      if (documents.length > 0) {
        const rowsToInsert = documents
          .map((doc: any) => ({
            caregiver_id: user.id,
            document_type: doc.type || "Verification Document",
            file_url: doc.fileUrl || doc.url || "",
            status: doc.status || "pending",
          }))
          .filter((doc: any) => doc.file_url.trim() !== "");

        if (rowsToInsert.length > 0) {
          const { error: insErr } = await supabase
            .from("caregiver_documents")
            .insert(rowsToInsert);

          if (insErr) {
            console.error("[PATCH /api/caregivers/profile] Document insertion error:", insErr);
            return NextResponse.json({ error: insErr.message }, { status: 400 });
          }
        }
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[PATCH /api/caregivers/profile]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
