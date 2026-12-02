// SPDX-License-Identifier: GPL-3.0-only
import { parseIPv4, sameSubnet } from '@mdg-filius/core';

export interface LanHost {
  readonly ipAddress: string;
  readonly subnetMask: string;
  readonly dhcpClient: boolean;
}

/** This introductory LAN uses ordinary IPv4 host addresses and /1–/30 masks. */
export function validLanHost(host: LanHost): boolean {
  if (host.dhcpClient) return false;
  const address = parseIPv4(host.ipAddress);
  const mask = parseIPv4(host.subnetMask);
  if (address === undefined || mask === undefined) return false;
  const firstOctet = address >>> 24;
  if (firstOctet === 0 || firstOctet === 127 || firstOctet >= 224) return false;
  const bits = mask.toString(2).padStart(32, '0');
  if (!/^1{1,30}0+$/.test(bits)) return false;
  const hostBits = (address & ~mask) >>> 0;
  return hostBits !== 0 && hostBits !== (~mask >>> 0);
}

export function compatibleLanHosts(first: LanHost, second: LanHost): boolean {
  return validLanHost(first) && validLanHost(second) &&
    parseIPv4(first.ipAddress) !== parseIPv4(second.ipAddress) &&
    parseIPv4(first.subnetMask) === parseIPv4(second.subnetMask) &&
    sameSubnet(first.ipAddress, second.ipAddress, first.subnetMask);
}
