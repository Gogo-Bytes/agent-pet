import { isUtf8 } from 'node:buffer';

const escapes = Buffer.from('"/\\bfnrt');

/**
 * The host can include user text even on a lifecycle event. Walk JSON syntax
 * in bytes, decoding only top-level field names and selected scalar values.
 * Never materialize skipped strings, nested objects or an input-wide string.
 */
export function readScalarFields(input: Buffer, fields: ReadonlySet<string>,
  presenceOnly?: ReadonlySet<string>): Record<string, unknown> {
  const record: Record<string, unknown> = Object.create(null);
  let pos = 0;
  const invalid = (): never => { throw new Error('Invalid hook input'); };
  const at = (char: string) => input[pos] === char.charCodeAt(0);
  const take = (char: string) => {
    if (!at(char)) return false;
    pos++;
    return true;
  };
  const spaces = () => {
    while (take(' ') || take('\t') || take('\n') || take('\r')) { /* JSON whitespace */ }
  };
  function skipString(): void {
    if (!take('"')) invalid();
    while (pos < input.length) {
      const byte = input[pos++]!;
      if (byte === '"'.charCodeAt(0)) return;
      if (byte < 32) invalid();
      if (byte !== '\\'.charCodeAt(0)) continue;
      if (take('u')) { // Unicode escape
        for (let i = 0; i < 4; i++) {
          const hex = input[pos++]!;
          if (!(hex >= 48 && hex <= 57 || hex >= 65 && hex <= 70 || hex >= 97 && hex <= 102)) invalid();
        }
      } else if (!escapes.includes(input[pos++]!)) invalid();
    }
    invalid();
  }
  function digits(): void {
    const start = pos;
    while (input[pos]! >= 48 && input[pos]! <= 57) pos++;
    if (pos === start) invalid();
  }
  function skipScalar(): void {
    if (at('"')) return skipString();
    for (const literal of ['true', 'false', 'null']) {
      if (!at(literal[0]!)) continue;
      for (const char of literal) if (!take(char)) invalid();
      return;
    }
    take('-');
    if (!take('0')) digits();
    if (take('.')) digits(); // fraction
    if (take('E') || take('e')) {
      if (!take('+')) take('-');
      digits();
    }
  }
  function container(depth: number): void {
    if (depth > 64) invalid();
    const object = take('{');
    if (!object && !take('[')) invalid();
    const end = object ? '}' : ']';
    spaces();
    if (take(end)) return;
    do {
      spaces();
      let field: string | undefined;
      if (object) {
        const start = pos;
        skipString();
        if (depth === 0) {
          const key: string = JSON.parse(input.toString('utf8', start, pos));
          if (fields.has(key) || presenceOnly?.has(key)) field = key;
        }
        spaces();
        if (!take(':')) invalid();
        spaces();
      }
      if (at('{') || at('[')) {
        if (field) invalid();
        container(depth + 1);
      } else {
        const start = pos;
        skipScalar();
        if (field) {
          if (Object.hasOwn(record, field)) invalid();
          record[field] = presenceOnly?.has(field)
            ? input[start] === 34 && pos - start > 2
            : JSON.parse(input.toString('utf8', start, pos));
        }
      }
      spaces();
    } while (take(','));
    if (!take(end)) invalid();
  }
  if (!isUtf8(input)) invalid();
  spaces();
  if (!at('{')) invalid();
  container(0);
  spaces();
  if (pos !== input.length) invalid();
  return record;
}
