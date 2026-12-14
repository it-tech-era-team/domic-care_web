import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeAppPath,
  buildAppFirstEmailLink,
  buildCustomSchemeUrl,
} from '../lib/deep-links.ts';

describe('Phase 5: App-First Email Links & Deep-Link Security', () => {
  it('sanitizes internal paths and strips allowed domiccare.com origins', () => {
    assert.equal(sanitizeAppPath('/user/bookings'), '/user/bookings');
    assert.equal(sanitizeAppPath('/caregiver/bookings?id=123'), '/caregiver/bookings?id=123');
    assert.equal(sanitizeAppPath('https://domiccare.com/user/bookings?tab=active'), '/user/bookings?tab=active');
    assert.equal(sanitizeAppPath('https://www.domiccare.com/caregiver/profile'), '/caregiver/profile');
  });

  it('blocks open redirects (external hosts, protocol-relative URLs, CRLF)', () => {
    assert.equal(sanitizeAppPath('https://evil.com/phish'), '/');
    assert.equal(sanitizeAppPath('//evil.com/phish'), '/');
    assert.equal(sanitizeAppPath('javascript:alert(1)'), '/');
    assert.equal(sanitizeAppPath('/user/bookings\r\nSet-Cookie: bad=1'), '/');
    assert.equal(sanitizeAppPath(''), '/');
  });

  it('builds App-First HTTPS bridge URLs with encoded path', () => {
    const link = buildAppFirstEmailLink('/user/bookings?highlight=abc', 'https://domiccare.com/');
    assert.equal(link, 'https://domiccare.com/open-app?path=%2Fuser%2Fbookings%3Fhighlight%3Dabc');
  });

  it('builds custom scheme fallback URIs safely', () => {
    assert.equal(
      buildCustomSchemeUrl('/caregiver/bookings'),
      'domiccare://open?path=%2Fcaregiver%2Fbookings'
    );
    assert.equal(
      buildCustomSchemeUrl('https://evil.com/steal'),
      'domiccare://open?path=%2F'
    );
  });
});
