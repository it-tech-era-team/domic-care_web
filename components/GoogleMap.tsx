'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CaregiverProfile } from '@/context/useCareConnect';
import { getGoogleMapsBrowserKey, loadGoogleMapsScript } from '@/lib/google-maps-client';
import { parseStructuredAddress } from '@/lib/address';

interface GoogleMapProps {
  caregivers: CaregiverProfile[];
  selectedCaregiverId: string | null;
  onSelectCaregiver: (id: string) => void;
  searchDistance: number; // in km
}

export default function GoogleMap({
  caregivers,
  selectedCaregiverId,
  onSelectCaregiver,
  searchDistance,
}: GoogleMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const infoWindowRef = useRef<any>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    const key = getGoogleMapsBrowserKey();
    if (!key) {
      setApiError('Google Maps API key not configured (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY).');
      return;
    }

    loadGoogleMapsScript()
      .then(() => setMapLoaded(true))
      .catch((err) => setApiError(err?.message || 'Failed to load Google Maps.'));
  }, []);

  useEffect(() => {
    if (!mapLoaded || !mapRef.current || !(window as any).google?.maps) return;
    const gmaps = (window as any).google.maps;

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = new gmaps.Map(mapRef.current, {
        center: { lat: 20.0, lng: 0.0 },
        zoom: 2,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
      });
      infoWindowRef.current = new gmaps.InfoWindow();
    }

    const map = mapInstanceRef.current;

    // Clear previous markers
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];

    const validCaregivers = caregivers.filter(
      (cg) =>
        typeof cg.latitude === 'number' &&
        typeof cg.longitude === 'number' &&
        !isNaN(cg.latitude) &&
        !isNaN(cg.longitude) &&
        (cg.latitude !== 0 || cg.longitude !== 0)
    );

    if (validCaregivers.length === 0) {
      map.setCenter({ lat: 20.0, lng: 0.0 });
      map.setZoom(2);
      return;
    }

    const bounds = new gmaps.LatLngBounds();

    validCaregivers.forEach((cg) => {
      const pos = { lat: Number(cg.latitude), lng: Number(cg.longitude) };
      const isSelected = selectedCaregiverId === cg.id;
      bounds.extend(pos);

      const marker = new gmaps.Marker({
        position: pos,
        map,
        title: cg.fullName,
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: isSelected ? 11 : 8,
          fillColor: isSelected ? '#4f46e5' : '#2563eb',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 2.5,
        },
        zIndex: isSelected ? 100 : 10,
      });

      const parsed = parseStructuredAddress(cg.address);
      const safeCity = parsed.city || cg.city || '';
      const safeArea = parsed.area || '';
      const locationParts = [
        safeArea ? `<b>Area:</b> ${safeArea}` : '',
        safeCity ? `<b>City:</b> ${safeCity}` : '',
      ]
        .filter(Boolean)
        .join(' &bull; ');

      const initials = (cg.fullName || 'C')
        .split(' ')
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

      const avatarHtml = cg.avatarUrl
        ? `<img src="${cg.avatarUrl}" onerror="this.style.display='none';" style="width:42px;height:42px;border-radius:12px;object-fit:cover;border:1px solid #e2e8f0;flex-shrink:0;" />`
        : `<div style="width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,#2563eb,#4f46e5);color:#fff;font-weight:900;font-size:13px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${initials}</div>`;

      const infoHtml = `
        <div style="font-family: Inter, system-ui, sans-serif; min-width: 220px; max-width: 270px; padding: 4px;">
          <div style="display:flex;align-items:center;gap:10px;">
            ${avatarHtml}
            <div style="min-width:0;">
              <div style="font-size: 13px; font-weight: 800; color: #0f172a;">${cg.fullName}</div>
              <div style="font-size: 12px; font-weight: 800; color: #2563eb; margin-top: 1px;">€${cg.hourlyRate}/hr</div>
              <div style="font-size: 11px; color: #64748b; margin-top: 2px;">
                ⭐ ${cg.rating ? Number(cg.rating).toFixed(1) : 'New'} • ${cg.experienceYears} yrs exp
              </div>
            </div>
          </div>
          ${locationParts ? `<div style="font-size: 11px; color: #475569; margin-top: 8px; padding-top: 6px; border-top: 1px solid #f1f5f9;">${locationParts}</div>` : ''}
          <a href="/user/caregiver/${cg.id}" style="display:block;margin-top:8px;text-align:center;background:#2563eb;color:#fff;font-size:11px;font-weight:700;padding:6px 10px;border-radius:8px;text-decoration:none;">
            View Caregiver Profile →
          </a>
        </div>
      `;

      marker.addListener('click', () => {
        onSelectCaregiver(cg.id);
        infoWindowRef.current?.setContent(infoHtml);
        infoWindowRef.current?.open(map, marker);
      });

      if (isSelected) {
        infoWindowRef.current?.setContent(infoHtml);
        infoWindowRef.current?.open(map, marker);
        map.panTo(pos);
        if ((map.getZoom() || 0) < 13) {
          map.setZoom(13);
        }
      }

      markersRef.current.push(marker);
    });

    if (!selectedCaregiverId) {
      if (validCaregivers.length === 1) {
        map.setCenter({
          lat: Number(validCaregivers[0].latitude),
          lng: Number(validCaregivers[0].longitude),
        });
        map.setZoom(12);
      } else {
        map.fitBounds(bounds, 48);
      }
    }
  }, [mapLoaded, caregivers, selectedCaregiverId, searchDistance, onSelectCaregiver]);

  if (apiError) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[300px] bg-slate-50 border border-slate-200 rounded-3xl p-6 text-center space-y-2">
        <p className="text-sm font-bold text-slate-800">Google Maps Ready</p>
        <p className="text-xs text-slate-500 max-w-sm">{apiError}</p>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full rounded-3xl overflow-hidden border border-slate-200 bg-slate-100 shadow-inner">
      {!mapLoaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-50/90 z-10 text-xs font-semibold text-slate-500">
          Loading Google Maps...
        </div>
      )}
      <div ref={mapRef} className="h-full w-full min-h-[340px]" />
    </div>
  );
}
