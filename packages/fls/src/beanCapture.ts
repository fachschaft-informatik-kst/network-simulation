// A decoded JavaBean (javabeans.ts) turned back into what javaBeansWriter.ts
// writes, so that a bean this package does not understand — a project's own
// application — is written again as the file had it. Java's primitive types
// come from the decoder (propertyKinds, argKinds, a call's kinds); a number
// without one was an Integer or a Double. The node's system software, which
// the bean refers to, is marked (SYSTEM_SOFTWARE_CLASS) and put back by the
// writer as the system software of the node it writes.
//
// What the writer's format cannot say is refused, never guessed: a value the
// decoder left unresolved, a Field, an object a static factory made, and an
// object the bean reached by a getter elsewhere in the file (another part of
// the node, whose identity a copy would lose). Objects the bean shares with
// itself stay shared.

import { isJavaObject, isUnresolved, type JavaArray, type JavaObject, type JavaValue, type PrimitiveKind } from './javabeans.js';
import type { BeanObject, BeanStatement, BeanValue } from './javaBeansWriter.js';

/** The class name of the mark where a captured bean refers to its node's system software. */
export const SYSTEM_SOFTWARE_CLASS = '#systemSoftware';

export type CaptureResult = { readonly bean: BeanObject } | { readonly failure: string };

class CaptureFailure extends Error {}

/**
 * The bean `object` as the writer writes it; `systemSoftware` is the node's
 * system software as the decoder has it.
 */
export function captureBean(object: JavaObject, systemSoftware: JavaValue | undefined): CaptureResult {
  const captured = new Map<JavaObject, BeanObject>();

  const value = (item: JavaValue, kind: PrimitiveKind | undefined): BeanValue => {
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'string') return kind === 'char' ? { kind: 'char', value: item } : item;
    if (typeof item === 'number' || typeof item === 'bigint') return number(item, kind);
    if (isJavaObject(item)) {
      if (item === systemSoftware) return { kind: 'object', className: SYSTEM_SOFTWARE_CLASS };
      if (item.fromGetter) throw new CaptureFailure(`it refers to ${item.className}, which a getter reaches elsewhere in the file`);
      return bean(item);
    }
    if (isUnresolved(item)) throw new CaptureFailure(`a value is unresolved (${item.reason})`);
    switch (item.kind) {
      case 'array':
        return { kind: 'array', componentClass: item.componentClass, items: (item as JavaArray).items.map((each) => value(each, undefined)) };
      case 'class':
        return { kind: 'class', name: item.name };
      default:
        throw new CaptureFailure(`it holds a Field (${item.className}.${item.name})`);
    }
  };

  const bean = (item: JavaObject): BeanObject => {
    const known = captured.get(item);
    if (known !== undefined) return known;
    if (item.factoryMethod !== undefined) throw new CaptureFailure(`${item.className}.${item.factoryMethod} makes an object this writer cannot`);
    const statements: BeanStatement[] = [];
    const result: BeanObject =
      item.staticField === undefined
        ? { kind: 'object', className: item.className, args: item.args.map((arg, index) => value(arg, item.argKinds[index])), statements }
        : { kind: 'object', className: item.className, staticField: item.staticField, statements };
    captured.set(item, result);
    statements.push(...statementsOf(item));
    return result;
  };

  /** Setters and getters with what follows on their results; the constructor's elements; the calls but reads. */
  const statementsOf = (item: JavaObject): BeanStatement[] => {
    const statements: BeanStatement[] = [];
    for (const [property, each] of item.properties) {
      if (item.propertiesFromGetters.has(property) && isJavaObject(each)) {
        statements.push({ get: property, statements: statementsOf(each) });
      } else {
        statements.push({ set: property, value: value(each, item.propertyKinds.get(property)) });
      }
    }
    for (const [index, element] of item.presetElements) {
      statements.push({ getIndex: index, statements: isJavaObject(element) ? statementsOf(element) : [] });
    }
    for (const [key, entry] of item.presetEntries) {
      statements.push({ call: 'get', args: [key], statements: isJavaObject(entry) ? statementsOf(entry) : [] });
    }
    for (const call of item.calls) {
      // A read (get(i), get(key)) is the preset element or entry above, or a value set before.
      if (call.method === 'get' && call.args.length === 1) continue;
      statements.push({ call: call.method, args: call.args.map((arg, index) => value(arg, call.kinds?.[index])) });
    }
    return statements;
  };

  try {
    return { bean: bean(object) };
  } catch (error) {
    if (error instanceof CaptureFailure) return { failure: error.message };
    throw error;
  }
}

function number(item: number | bigint, kind: PrimitiveKind | undefined): BeanValue {
  switch (kind) {
    case 'byte':
    case 'short':
    case 'int':
      return { kind, value: Number(item) };
    case 'long':
      return { kind: 'long', value: item };
    case 'float':
    case 'double':
      return { kind, value: Number(item) };
    case 'char':
      return { kind: 'char', value: String.fromCharCode(Number(item)) };
    default:
      // An Integer, or a Double where the number has a fraction.
      return typeof item === 'number' && !Number.isInteger(item) ? { kind: 'double', value: item } : { kind: 'int', value: Number(item) };
  }
}

/** The bean with each mark of the system software replaced by `systemSoftware`. */
export function withSystemSoftware(value: BeanValue, systemSoftware: BeanValue): BeanValue {
  const seen = new Map<BeanObject, BeanObject>();
  const replace = (item: BeanValue): BeanValue => {
    if (item === null || typeof item !== 'object') return item;
    if (item.kind === 'array') return { ...item, items: item.items.map(replace) };
    if (item.kind !== 'object') return item;
    if (item.className === SYSTEM_SOFTWARE_CLASS) return systemSoftware;
    return object(item);
  };
  const statement = (each: BeanStatement): BeanStatement => {
    if ('set' in each || 'setIndex' in each) return { ...each, value: replace(each.value) };
    if ('call' in each) return { ...each, args: each.args.map(replace), ...(each.statements === undefined ? {} : { statements: each.statements.map(statement) }) };
    return { ...each, statements: each.statements.map(statement) };
  };
  const object = (item: BeanObject): BeanObject => {
    const known = seen.get(item);
    if (known !== undefined) return known;
    const statements: BeanStatement[] = [];
    const result: BeanObject = { ...item, ...(item.args === undefined ? {} : { args: item.args.map(replace) }), statements };
    seen.set(item, result);
    statements.push(...(item.statements ?? []).map(statement));
    return result;
  };
  return replace(value);
}
