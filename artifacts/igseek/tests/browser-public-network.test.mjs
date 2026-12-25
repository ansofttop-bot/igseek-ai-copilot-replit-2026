// Pure egress-policy checks: no HTTP requests and no real DNS queries.
// Run on Node 24+: node --test artifacts/igseek/tests/browser-public-network.test.mjs
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import test from 'node:test';
import { isPublicAddress, publicUrl, resolvePublicHost } from '../src/lib/browser-public-network.ts';

test('egress accepts only globally routable unicast addresses', () => {
  for (const address of ['93.184.216.34', '2606:4700:4700::1111']) assert.equal(isPublicAddress(address), true, address);
  for (const address of ['127.0.0.1','10.0.0.1','192.168.10.1','172.31.10.1','169.254.1.1','100.64.0.1','0.0.0.0','224.0.0.1','198.51.100.1','::1','::','fc00::1','fe80::1','::ffff:127.0.0.1','2001:db8::1','bad']) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test('URL policy accepts a normal page, rejects credentials, local schemes, nonweb ports and nonpublic destinations', () => {
  assert.equal(publicUrl('https://example.com/a?q=b').href, 'https://example.com/a?q=b');
  for (const value of ['file:///tmp/fixture.txt','about:blank','ftp://example.com/a','https://user@example.com/','https://example.com:1234/', 'http://localhost/','http://[::1]/','http://192.168.1.1/','http://service.internal/']) {
    assert.throws(() => publicUrl(value), undefined, value);
  }
});

test('all candidate DNS addresses must be public, not just the first one; chosen target is an IP', async (t) => {
  const records = [{family:4,address:'93.184.216.34'}, {family:6,address:'2606:4700:4700::1111'}];
  const lookup = t.mock.method(dns, 'lookup', async (hostname, options) => {
    assert.equal(hostname, 'fixture.example.com'); assert.equal(options.all,true);
    return [...records];
  });
  assert.equal(await resolvePublicHost('fixture.example.com'), records[0].address);
  records.push({family:4, address:'192.168.10.50'});
  await assert.rejects(() => resolvePublicHost('fixture.example.com'));
  records.splice(0); await assert.rejects(() => resolvePublicHost('fixture.example.com'));
  assert.equal(lookup.mock.calls.length, 3);
});
