import { readScalarFields } from '../hook-runtime/fields.js';

const fields = new Set([
  'hookEventName', 'conversationId', 'invocationNum', 'terminationReason', 'fullyIdle', 'continuationActive',
]);

export function readEventFields(input: Buffer): Record<string, unknown> {
  return readScalarFields(input, fields);
}
