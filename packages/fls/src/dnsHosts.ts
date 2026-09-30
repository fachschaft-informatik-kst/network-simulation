// Java's DNS server keeps its records in the text file /dns/hosts and reads
// them on every query (DNSServer.leseRecordListe, ResourceRecord(String)).
// Measured on test/dns-hosts.cases.txt against Java (dns-hosts.java.json)
// and Swift (dns-hosts.swift.json); where the two differ, Java decides:
//  - fields are split at single spaces only: a tab or NBSP joins two fields;
//  - there are no comments, no "IN" and no zone-file order;
//  - a TTL that is not a Java int silently becomes 3600;
//  - a name Java does not accept becomes the empty name, and the record
//    still counts - it just never answers, like any record whose type is
//    not exactly A, MX or NS (lower-case "a" included);
//  - duplicates stay.

import type { DnsResourceRecord } from '@mdg-filius/core';
import { javaFileContent } from './javaFileSystem.js';
import { javaIpCheck, javaParseInt } from './javaIp.js';
import { javaTrim } from './javaString.js';
import type { FlsFileTree } from './systemSoftware.js';

/** A record as Java's ResourceRecord holds it (the getters). */
export interface JavaResourceRecord {
  readonly domainName: string;
  readonly type: string;
  readonly ttl: number;
  readonly rdata: string;
}

export const DNS_HOSTS_PATH = '/dns/hosts';

// EingabenUeberpruefung.musterDomain, including its quirks: labels start with
// a letter, labels after the first may hold a backslash, and the empty
// string is a valid domain.
export const JAVA_DOMAIN = /^([a-zA-Z]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z]([a-zA-Z0-9\\-]{0,61}[a-zA-Z0-9])?)*)?\.?$/;
// EingabenUeberpruefung.musterIpAdresse.
const JAVA_IP_ADDRESS =
  /^(0*([1-9]?[0-9]?|1[0-9]{1,2}|2[0-4]?[0-9]|25[0-5]))\.((0*(1?[0-9]{1,2}|2[0-4]?[0-9]|25[0-5]))\.){2}(0*(1?[0-9]{1,2}|2[0-4]?[0-9]|25[0-5]))$/;

/** The content of /dns/hosts as Java's DNS server finds it (see javaFileSystem.ts). */
export function javaHostsFileContent(root: FlsFileTree | undefined): string | undefined {
  return javaFileContent(root, DNS_HOSTS_PATH);
}

/** `DNSServer.leseRecordListe` on the content of /dns/hosts. */
export function readJavaDnsHosts(content: string): JavaResourceRecord[] {
  const records: JavaResourceRecord[] = [];
  for (const token of content.split('\n')) {
    const line = javaTrim(token);
    // line.split(" ", 5).length < 4: fewer than three single spaces.
    if (line === '' || line.split(' ').length < 4) continue;
    const record = javaResourceRecord(line);
    if (isValidJavaRecord(record)) records.push(record);
  }
  return records;
}

/** `new ResourceRecord(line)`: up to four space-separated fields. */
function javaResourceRecord(line: string): JavaResourceRecord {
  const fields = line.split(' ').filter((field) => field !== '').map(javaTrim);
  let domainName = '';
  let type = 'A';
  let ttl = 3600;
  let rdata = '';
  if (fields[0] !== undefined && JAVA_DOMAIN.test(fields[0])) {
    domainName = fields[0].endsWith('.') ? fields[0] : `${fields[0]}.`;
  }
  if (fields[1] !== undefined) type = fields[1];
  if (fields[2] !== undefined) ttl = javaParseInt(fields[2]) ?? ttl;
  if (fields[3] !== undefined) {
    // Java tests ".*\." (no line terminator before the dot); a target with
    // one fails the domain check anyway, so endsWith says the same.
    const needsDot = (type === 'NS' || type === 'MX') && !fields[3].endsWith('.');
    rdata = needsDot ? `${fields[3]}.` : fields[3];
  }
  return { domainName, type, ttl, rdata };
}

function isValidJavaRecord(record: JavaResourceRecord): boolean {
  switch (record.type) {
    case 'A':
      return JAVA_DOMAIN.test(record.domainName) && JAVA_IP_ADDRESS.test(record.rdata);
    case 'MX':
    case 'NS':
      return JAVA_DOMAIN.test(record.domainName) && JAVA_DOMAIN.test(record.rdata);
    default:
      return true;
  }
}

/**
 * The records Java answers with, in the model's form: Java looks them up by
 * type (exactly "A", "MX", "NS") and by name ignoring case, so a record with
 * the empty name or another type never answers and is left out. The file
 * itself stays as it is.
 */
export function dnsRecordsOf(records: readonly JavaResourceRecord[], warn: (message: string) => void): DnsResourceRecord[] {
  const answered: DnsResourceRecord[] = [];
  for (const record of records) {
    if (record.domainName === '') continue;
    const name = record.domainName === '.' ? '.' : record.domainName.slice(0, -1).toLowerCase();
    switch (record.type) {
      case 'A': {
        const address = javaIpCheck(record.rdata);
        if (address === null) {
          warn(`DNS record '${name} A ${record.rdata}' has no usable IPv4 address, left out (it stays in ${DNS_HOSTS_PATH})`);
          continue;
        }
        answered.push({ name, type: 'A', ttlSeconds: record.ttl, target: address });
        break;
      }
      case 'MX':
      case 'NS':
        answered.push({ name, type: record.type, ttlSeconds: record.ttl, target: record.rdata.toLowerCase() });
        break;
      default:
        break;
    }
  }
  return answered;
}
