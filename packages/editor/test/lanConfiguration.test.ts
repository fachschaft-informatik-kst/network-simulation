// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { compatibleLanHosts, validLanHost } from '../src/design/lanConfiguration.js';

const host = (ipAddress: string, subnetMask = '255.255.255.0', dhcpClient = false) => ({ ipAddress, subnetMask, dhcpClient });

describe('introductory LAN validation', () => {
  it('accepts different private ranges and conventional subnet sizes', () => {
    expect(compatibleLanHosts(host('192.168.1.10'), host('192.168.1.20'))).toBe(true);
    expect(compatibleLanHosts(host('10.20.30.5', '255.255.255.192'), host('10.20.30.62', '255.255.255.192'))).toBe(true);
  });
  it('rejects duplicate, different subnet and different mask configurations', () => {
    expect(compatibleLanHosts(host('10.1.1.1'), host('10.1.1.1'))).toBe(false);
    expect(compatibleLanHosts(host('10.1.1.1'), host('10.1.2.1'))).toBe(false);
    expect(compatibleLanHosts(host('10.1.1.1'), host('10.1.1.2', '255.255.255.128'))).toBe(false);
  });
  it('rejects invalid addresses, network and broadcast addresses, DHCP and unsupported masks', () => {
    for (const value of [
      host('0.0.0.0'), host('127.0.0.1'), host('224.0.0.1'), host('999.1.1.1'),
      host('192.168.1.0'), host('192.168.1.255'), host('192.168.1.2', '255.0.255.0'),
      host('192.168.1.2', '255.255.255.254'), host('192.168.1.2', '255.255.255.255'),
      host('192.168.1.2', '255.255.255.0', true),
    ]) expect(validLanHost(value)).toBe(false);
  });
});
