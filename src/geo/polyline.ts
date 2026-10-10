import type { LatLng } from '../types';

/** Decode a Google-style encoded polyline. Valhalla uses precision 6. */
export function decodePolyline(str: string, precision = 6): LatLng[] {
  const factor = Math.pow(10, precision);
  const coords: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < str.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    coords.push({ lat: lat / factor, lng: lng / factor });
  }
  return coords;
}

export function encodePolyline(coords: LatLng[], precision = 6): string {
  const factor = Math.pow(10, precision);
  let out = '';
  let prevLat = 0;
  let prevLng = 0;
  const encodeNum = (num: number) => {
    let v = num < 0 ? ~(num << 1) : num << 1;
    let s = '';
    while (v >= 0x20) {
      s += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    s += String.fromCharCode(v + 63);
    return s;
  };
  for (const c of coords) {
    const lat = Math.round(c.lat * factor);
    const lng = Math.round(c.lng * factor);
    out += encodeNum(lat - prevLat) + encodeNum(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}
