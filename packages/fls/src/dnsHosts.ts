// Java's DNS server keeps its records in the text file /dns/hosts; reading
// it lives in the core (runtime/dnsHosts.ts), whose engine answers from the
// file as Java's server does. Here: finding the file in a project's tree.

import { isHostsDomainName } from '@mdg-filius/core';
import { javaFileContent } from './javaFileSystem.js';
import type { FlsFileTree } from './systemSoftware.js';

export { DNS_HOSTS_PATH, dnsRecordsOf, readDnsHosts, type HostsRecord } from '@mdg-filius/core';

/** A domain name as Java's patterns should mean it (core's isHostsDomainName). */
export const isDomainName = isHostsDomainName;

/** The content of /dns/hosts as Java's DNS server finds it (see javaFileSystem.ts). */
export function javaHostsFileContent(root: FlsFileTree | undefined): string | undefined {
  return javaFileContent(root, '/dns/hosts');
}
