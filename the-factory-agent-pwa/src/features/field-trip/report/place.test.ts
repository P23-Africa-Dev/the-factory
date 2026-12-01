import { describe, expect, it } from 'vitest';
import { formatDistance, mapsUrlFor, placeLine, plusCode, shortPlusCode } from './place';

describe('stop place details', () => {
  it('encodes plus codes like the server and Open Location Code', () => {
    expect(plusCode(47.36559, 8.524997)).toBe('8FVC9G8F+6XQ');
    expect(plusCode(-41.2730625, 174.7859375).startsWith('4VCPPQGP+Q9')).toBe(true);
    // The production stop in Ojo, Lagos (same value the backend computes).
    expect(shortPlusCode(6.4668414, 3.1636506)).toBe('F587+PFJ');
  });

  it('shows the plus code and the landmark as context, never as the address', () => {
    expect(
      placeLine('Ilogbo Road, Ojo, Lagos', {
        precision: 'street',
        plus_code: 'F587+PFJ',
        landmark: { name: 'Redeem Medical Center Annex', distance_m: 504 },
      }),
    ).toBe('Plus code F587+PFJ · near Redeem Medical Center Annex (500 m)');
  });

  it('does not repeat a plus code that is already the address', () => {
    expect(placeLine('Plus code F587+PFJ, Ojo', { precision: 'area', plus_code: 'F587+PFJ', landmark: null })).toBeNull();
  });

  it('rounds distances for reading', () => {
    expect(formatDistance(8)).toBe('10 m');
    expect(formatDistance(1530)).toBe('1.5 km');
  });

  it('links to the exact spot in Google Maps', () => {
    expect(mapsUrlFor(6.4668414, 3.1636506)).toBe('https://www.google.com/maps/search/?api=1&query=6.466841,3.163651');
  });
});
