'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { LocateFixed } from 'lucide-react';
import { CaregiverProfile } from '@/context/useCareConnect';
import { getGoogleMapsBrowserKey, loadGoogleMapsScript } from '@/lib/google-maps-client';
import { parseStructuredAddress } from '@/lib/address';

interface GoogleMapProps {
  caregivers: CaregiverProfile[];
  selectedCaregiverId: string | null;
  onSelectCaregiver: (id: string) => void;
  searchDistance: number; // in km
}

const DEFAULT_FALLBACK_CENTER = { lat: 42.6977, lng: 23.3219 }; // Sofia, Bulgaria

export default function GoogleMap({
  caregivers,
  selectedCaregiverId,
  onSelectCaregiver,
  searchDistance,
}: GoogleMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const userMarkerRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  const detectCurrentLocation = useCallback((recenter = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setUserLocation(coords);
        setIsLocating(false);
        if (recenter && mapInstanceRef.current) {
          mapInstanceRef.current.panTo(coords);
          mapInstanceRef.current.setZoom(13);
        }
      },
      () => {
        setIsLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  }, []);

  useEffect(() => {
    const key = getGoogleMapsBrowserKey();
    if (!key) {
      setApiError('Google Maps API key not configured (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY).');
      return;
    }

    loadGoogleMapsScript()
      .then(() => setMapLoaded(true))
      .catch((err) => setApiError(err?.message || 'Failed to load Google Maps.'));

    detectCurrentLocation(false);
  }, [detectCurrentLocation]);

  useEffect(() => {
    if (!mapLoaded || !mapRef.current || !(window as any).google?.maps) return;
    const gmaps = (window as any).google.maps;

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = new gmaps.Map(mapRef.current, {
        center: userLocation || DEFAULT_FALLBACK_CENTER,
        zoom: userLocation ? 12 : 6,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
      });
      infoWindowRef.current = new gmaps.InfoWindow();
    }

    const map = mapInstanceRef.current;

    // Clear previous caregiver markers
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];

    // Render / update distinct blue User Current Location marker
    if (userMarkerRef.current) {
      userMarkerRef.current.setMap(null);
      userMarkerRef.current = null;
    }
    if (userLocation) {
      userMarkerRef.current = new gmaps.Marker({
        position: userLocation,
        map,
        title: 'Your Current Location',
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: '#0284c7',
          fillOpacity: 1,
          strokeColor: '#bae6fd',
          strokeWeight: 5,
        },
        zIndex: 200,
      });
    }

    const validCaregivers = caregivers.filter(
      (cg) =>
        typeof cg.latitude === 'number' &&
        typeof cg.longitude === 'number' &&
        !isNaN(cg.latitude) &&
        !isNaN(cg.longitude) &&
        (cg.latitude !== 0 || cg.longitude !== 0)
    );

    if (validCaregivers.length === 0) {
      map.setCenter(userLocation || DEFAULT_FALLBACK_CENTER);
      map.setZoom(userLocation ? 12 : 6);
      return;
    }

    validCaregivers.forEach((cg) => {
      const pos = { lat: Number(cg.latitude), lng: Number(cg.longitude) };
      const isSelected = selectedCaregiverId === cg.id;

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
      if (userLocation) {
        map.setCenter(userLocation);
        map.setZoom(12);
      } else {
        map.setCenter(DEFAULT_FALLBACK_CENTER);
        map.setZoom(6);
      }
    }
  }, [mapLoaded, caregivers, selectedCaregiverId, searchDistance, onSelectCaregiver, userLocation]);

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
      <button
        type="button"
        onClick={() => detectCurrentLocation(true)}
        disabled={isLocating}
        title="Center on my current location"
        className="absolute bottom-4 left-4 z-10 inline-flex items-center gap-1.5 rounded-xl bg-white/95 border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 shadow-md hover:bg-blue-50 hover:text-blue-700 transition-colors cursor-pointer disabled:opacity-60"
      >
        <LocateFixed className={`h-3.5 w-3.5 text-blue-600 ${isLocating ? 'animate-pulse' : ''}`} />
        <span>{isLocating ? 'Locating...' : 'My Location'}</span>
      </button>
      <div ref={mapRef} className="h-full w-full min-h-[340px]" />
    </div>
  );
}
