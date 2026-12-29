/* eslint-disable @typescript-eslint/no-explicit-any */
// Google Maps implementation of <MapView>. It is only loaded when VITE_GOOGLE_MAPS_KEY is set.
// NOTE: written against the Maps JavaScript API docs but not exercised yet (no key at build time).
import { useEffect, useRef } from 'react';
import { MAPS_KEY, type MapViewProps } from './MapView';

let loader: Promise<any> | null = null;
function loadGoogle(): Promise<any> {
  const w = window as any;
  if (w.google?.maps) return Promise.resolve(w.google);
  loader ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(MAPS_KEY)}&v=weekly&loading=async`;
    s.async = true;
    s.onload = () => resolve(w.google);
    s.onerror = () => reject(new Error('Google Maps failed to load'));
    document.head.appendChild(s);
  });
  return loader;
}

export default function GoogleMapView({ center, radiusKm, pins = [], heat = [], onChange, height = 240, approximate, ariaLabel }: MapViewProps) {
  const el = useRef<HTMLDivElement>(null);
  const state = useRef<{ map?: any; layers: any[]; marker?: any }>({ layers: [] });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    let dead = false;
    void loadGoogle().then((g) => {
      if (dead || !el.current) return;
      const c = center ?? pins[0]?.point ?? heat[0]?.point ?? { lat: 23.79, lon: 90.41 };
      const map = new g.maps.Map(el.current, { center: { lat: c.lat, lng: c.lon }, zoom: 13, disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy' });
      state.current.map = map;
      map.addListener('click', (e: any) => onChangeRef.current?.({ lat: +e.latLng.lat().toFixed(5), lon: +e.latLng.lng().toFixed(5) }));
      draw(g);
    });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function draw(g: any) {
    const s = state.current;
    if (!s.map) return;
    s.layers.forEach((l) => l.setMap(null));
    s.layers = [];
    s.marker = undefined;
    const bounds = new g.maps.LatLngBounds();
    if (center) {
      const pos = { lat: center.lat, lng: center.lon };
      bounds.extend(pos);
      if (approximate) s.layers.push(new g.maps.Circle({ map: s.map, center: pos, radius: 250, fillOpacity: 0.25, strokeWeight: 2, fillColor: '#0f766e', strokeColor: '#0f766e' }));
      else {
        s.marker = new g.maps.Marker({ map: s.map, position: pos, draggable: !!onChangeRef.current });
        s.marker.addListener('dragend', (e: any) => onChangeRef.current?.({ lat: +e.latLng.lat().toFixed(5), lon: +e.latLng.lng().toFixed(5) }));
        s.layers.push(s.marker);
      }
      if (radiusKm) {
        const circle = new g.maps.Circle({ map: s.map, center: pos, radius: radiusKm * 1000, fillOpacity: 0.08, strokeWeight: 2, fillColor: '#0f766e', strokeColor: '#0f766e' });
        s.layers.push(circle);
        bounds.union(circle.getBounds());
      }
    }
    for (const p of pins) {
      const pos = { lat: p.point.lat, lng: p.point.lon };
      bounds.extend(pos);
      s.layers.push(new g.maps.Marker({ map: s.map, position: pos, title: p.label }));
    }
    for (const h of heat) {
      const pos = { lat: h.point.lat, lng: h.point.lon };
      bounds.extend(pos);
      s.layers.push(new g.maps.Circle({ map: s.map, center: pos, radius: 600 + h.weight * 300, fillOpacity: 0.3, strokeWeight: 1, fillColor: '#b91c1c', strokeColor: '#b91c1c' }));
    }
    if (!bounds.isEmpty()) s.map.fitBounds(bounds, 24);
  }

  useEffect(() => {
    const g = (window as any).google;
    if (g?.maps && state.current.map) draw(g);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.lat, center?.lon, radiusKm, approximate, JSON.stringify(pins), JSON.stringify(heat)]);

  return <div className="map" style={{ height }}><div ref={el} style={{ position: 'absolute', inset: 0 }} role="application" aria-label={ariaLabel ?? 'Map'} /></div>;
}
