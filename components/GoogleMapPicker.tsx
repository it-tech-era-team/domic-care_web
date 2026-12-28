'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { MapPin, LocateFixed, Search, Loader2, AlertCircle } from 'lucide-react';
import { getGoogleMapsBrowserKey, loadGoogleMapsScript } from '@/lib/google-maps-client';

interface GoogleMapPickerProps {
  address: string;
  city: string;
  onAddressChange: (address: string) => void;
  onCityChange: (city: string) => void;
  onLocationChange: (coords: { latitude: number; longitude: number }) => void;
  savedLatitude?: number | null;
  savedLongitude?: number | null;
  defaultZoom?: number;
}

const FALLBACK_LAT = 42.6977; // Sofia, Bulgaria (no hardcoded Pakistan location)
const FALLBACK_LNG = 23.3219;

export default function GoogleMapPicker({
  address,
  city,
  onAddressChange,
  onCityChange,
  onLocationChange,
  savedLatitude = null,
  savedLongitude = null,
  defaultZoom = 15,
}: GoogleMapPickerProps) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerInstanceRef = useRef<any>(null);
  const suggestionsBoxRef = useRef<HTMLDivElement | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isMapLoaded, setIsMapLoaded] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    const key = getGoogleMapsBrowserKey();
    if (!key) {
      setError('Google Maps API key not configured (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY).');
      return;
    }

    loadGoogleMapsScript()
      .then(() => setIsMapLoaded(true))
      .catch((err) => setError(err?.message || 'Failed to load Google Maps.'));
  }, []);

  const reverseGeocode = useCallback(
    async (lat: number, lng: number) => {
      try {
        const res = await fetch(`/api/location/reverse?lat=${lat}&lon=${lng}`);
        if (!res.ok) return;
        const json = await res.json();
        if (json?.data) {
          if (json.data.displayName) onAddressChange(json.data.displayName);
          if (json.data.city) onCityChange(json.data.city);
        }
      } catch {}
    },
    [onAddressChange, onCityChange]
  );

  useEffect(() => {
    if (!isMapLoaded || !mapRef.current || !(window as any).google?.maps) return;
    const gmaps = (window as any).google.maps;

    const initialLat =
      typeof savedLatitude === 'number' && !isNaN(savedLatitude) && savedLatitude !== 0
        ? savedLatitude
        : FALLBACK_LAT;
    const initialLng =
      typeof savedLongitude === 'number' && !isNaN(savedLongitude) && savedLongitude !== 0
        ? savedLongitude
        : FALLBACK_LNG;

    if (!mapInstanceRef.current) {
      const map = new gmaps.Map(mapRef.current, {
        center: { lat: initialLat, lng: initialLng },
        zoom: defaultZoom,
        mapTypeControl: false,
        streetViewControl: false,
      });

      const marker = new gmaps.Marker({
        position: { lat: initialLat, lng: initialLng },
        map,
        draggable: true,
      });

      marker.addListener('dragend', () => {
        const pos = marker.getPosition();
        if (!pos) return;
        const lat = pos.lat();
        const lng = pos.lng();
        onLocationChange({ latitude: lat, longitude: lng });
        reverseGeocode(lat, lng);
      });

      map.addListener('click', (e: any) => {
        if (!e?.latLng) return;
        const lat = e.latLng.lat();
        const lng = e.latLng.lng();
        marker.setPosition({ lat, lng });
        map.panTo({ lat, lng });
        onLocationChange({ latitude: lat, longitude: lng });
        reverseGeocode(lat, lng);
      });

      mapInstanceRef.current = map;
      markerInstanceRef.current = marker;

      // Auto-center on user's real live browser location when no saved coordinates exist
      const hasSavedCoords =
        typeof savedLatitude === 'number' &&
        !isNaN(savedLatitude) &&
        savedLatitude !== 0 &&
        typeof savedLongitude === 'number' &&
        !isNaN(savedLongitude) &&
        savedLongitude !== 0;

      if (!hasSavedCoords && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            marker.setPosition({ lat, lng });
            map.setCenter({ lat, lng });
            map.setZoom(13);
            onLocationChange({ latitude: lat, longitude: lng });
          },
          () => {
            // Keep default fallback center cleanly if user declines permission
          },
          { enableHighAccuracy: false, timeout: 8000 }
        );
      }
    }
  }, [isMapLoaded, savedLatitude, savedLongitude, defaultZoom, onLocationChange, reverseGeocode]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (suggestionsBoxRef.current && !suggestionsBoxRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleAddressInput = (value: string) => {
    onAddressChange(value);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);

    if (value.trim().length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    searchDebounceRef.current = setTimeout(async () => {
      try {
        setIsSearching(true);
        const res = await fetch(`/api/location/autocomplete?q=${encodeURIComponent(value.trim())}`);
        if (res.ok) {
          const json = await res.json();
          const items = json?.data || [];
          setSuggestions(items);
          setShowSuggestions(items.length > 0);
        }
      } catch {
      } finally {
        setIsSearching(false);
      }
    }, 350);
  };

  const handleSelectSuggestion = (item: any) => {
    setShowSuggestions(false);
    if (item.displayName) onAddressChange(item.displayName);
    if (item.city) onCityChange(item.city);
    if (typeof item.latitude === 'number' && typeof item.longitude === 'number') {
      const lat = item.latitude;
      const lng = item.longitude;
      onLocationChange({ latitude: lat, longitude: lng });
      if (markerInstanceRef.current && mapInstanceRef.current) {
        markerInstanceRef.current.setPosition({ lat, lng });
        mapInstanceRef.current.panTo({ lat, lng });
        mapInstanceRef.current.setZoom(defaultZoom);
      }
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        onLocationChange({ latitude: lat, longitude: lng });
        if (markerInstanceRef.current && mapInstanceRef.current) {
          markerInstanceRef.current.setPosition({ lat, lng });
          mapInstanceRef.current.panTo({ lat, lng });
          mapInstanceRef.current.setZoom(defaultZoom);
        }
        reverseGeocode(lat, lng);
        setIsLocating(false);
      },
      () => {
        setError('Unable to detect your current location.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-3">
      <div className="relative" ref={suggestionsBoxRef}>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={address}
              onChange={(e) => handleAddressInput(e.target.value)}
              placeholder="Search street, area, or city with Google Maps..."
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-10 pr-9 py-2.5 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            {isSearching && (
              <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-blue-600" />
            )}
          </div>
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={isLocating}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer disabled:opacity-50"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            <span>{isLocating ? 'Locating...' : 'Locate'}</span>
          </button>
        </div>

        {showSuggestions && suggestions.length > 0 && (
          <div className="absolute z-50 mt-1.5 w-full rounded-2xl border border-slate-200 bg-white shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
            {suggestions.map((item, idx) => (
              <button
                key={item.id || idx}
                type="button"
                onClick={() => handleSelectSuggestion(item)}
                className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-blue-50 flex items-start gap-2 cursor-pointer"
              >
                <MapPin className="h-3.5 w-3.5 text-blue-600 shrink-0 mt-0.5" />
                <span className="font-semibold text-slate-800">{item.displayName}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-semibold text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : (
        <div className="h-64 w-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
          <div ref={mapRef} className="h-full w-full" />
        </div>
      )}
    </div>
  );
}
