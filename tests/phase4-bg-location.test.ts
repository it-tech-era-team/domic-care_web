import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  containsCyrillic,
  resolveLocationSearchParams,
  buildPlacesAutocompletePayload,
} from '../lib/location-helper.ts';

describe('Phase 4: Bulgarian (bg) & Cyrillic Address Autocomplete Helpers', () => {
  it('detects Cyrillic characters accurately while returning false for Latin text', () => {
    assert.equal(containsCyrillic('София, бул. Витоша'), true);
    assert.equal(containsCyrillic('Пловдив 4000'), true);
    assert.equal(containsCyrillic('Sofia, Vitosha Blvd'), false);
    assert.equal(containsCyrillic('12345'), false);
  });

  it('auto-switches to Bulgarian (bg) + BG region bias when Cyrillic query is typed even if UI is EN', () => {
    const resolved = resolveLocationSearchParams({
      query: 'София център',
      requestedLang: 'en',
      cookieLang: '/en/en',
    });
    assert.equal(resolved.hasCyrillic, true);
    assert.equal(resolved.languageCode, 'bg');
    assert.equal(resolved.regionCode, 'BG');

    const payload = buildPlacesAutocompletePayload('София център', resolved);
    assert.equal(payload.languageCode, 'bg');
    assert.equal(payload.regionCode, 'BG');
    assert.equal(payload.includedRegionCodes, undefined);
  });

  it('applies Bulgarian language & BG region bias when lang=bg or googtrans cookie has bg', () => {
    const fromParam = resolveLocationSearchParams({
      query: 'Sofia',
      requestedLang: 'bg',
    });
    assert.equal(fromParam.languageCode, 'bg');
    assert.equal(fromParam.regionCode, 'BG');

    const fromCookie = resolveLocationSearchParams({
      query: 'Pleven',
      requestedLang: 'en',
      cookieLang: '/en/bg',
    });
    assert.equal(fromCookie.languageCode, 'bg');
    assert.equal(fromCookie.regionCode, 'BG');
  });

  it('keeps English + worldwide (unbiased) search for Latin queries when UI is EN', () => {
    const resolved = resolveLocationSearchParams({
      query: 'London Baker Street',
      requestedLang: 'en',
      cookieLang: '',
    });
    assert.equal(resolved.hasCyrillic, false);
    assert.equal(resolved.languageCode, 'en');
    assert.equal(resolved.regionCode, undefined);

    const payload = buildPlacesAutocompletePayload('London Baker Street', resolved);
    assert.equal(payload.languageCode, 'en');
    assert.equal(payload.regionCode, undefined);
  });

  it('honors optional ISO-2 country filter when provided', () => {
    const resolved = resolveLocationSearchParams({
      query: 'Varna',
      requestedLang: 'bg',
      countryFilter: 'bg',
    });
    const payload = buildPlacesAutocompletePayload('Varna', resolved);
    assert.deepEqual(payload.includedRegionCodes, ['BG']);
  });
});
