import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DomainEvent } from '../../messaging/domain-event';
import { NonRetryableEventError } from '../../messaging/event-handler.registry';
import { HANDLED_EVENT_TYPES } from './message-templates';
import { checkPayload, PAYLOAD_RULES } from './payload-rules';

/**
 * Test 3 (`RE.NOTIFICATION/Component_Class_Design.md §3`, `API_Spec.md §9`, C37): quy tắc payload viết tay cho trường
 * notification dùng; mọi ví dụ trong contracts qua; đối chiếu với schema để lệch hợp đồng thì đỏ; dữ liệu sai trượt;
 * trường lạ được bỏ qua.
 */
const EVENTS_DIR = resolve(__dirname, '..', '..', '..', '..', '..', 'contracts', 'events');
type Payload = Record<string, unknown>;
type JsonSchema = {
  type?: string;
  format?: string;
  enum?: string[];
  minimum?: number;
  required?: string[];
  properties?: Record<string, JsonSchema>;
};

const example = (eventType: string): DomainEvent<Payload> =>
  JSON.parse(
    readFileSync(resolve(EVENTS_DIR, 'examples', `${eventType}.v1.json`), 'utf8'),
  ) as DomainEvent<Payload>;
const withPayload = (eventType: string, over: Payload): DomainEvent<Payload> => {
  const e = example(eventType);
  return { ...e, payload: { ...e.payload, ...over } };
};
/** Schema của `payload` trong file `<eventType>.v1.schema.json`. */
function payloadSchema(eventType: string): JsonSchema {
  const root = JSON.parse(
    readFileSync(resolve(EVENTS_DIR, `${eventType}.v1.schema.json`), 'utf8'),
  ) as unknown;
  const find = (o: unknown): JsonSchema | undefined => {
    if (!o || typeof o !== 'object') return undefined;
    const props = (o as JsonSchema).properties;
    if (props?.payload) return props.payload;
    for (const v of Object.values(o)) {
      const r = find(v);
      if (r) return r;
    }
    return undefined;
  };
  const s = find(root);
  if (!s) throw new Error(`Không thấy payload trong schema ${eventType}`);
  return s;
}

describe('payload-rules (test 3)', () => {
  it('có quy tắc cho đúng 27 loại notification nghe', () => {
    expect(Object.keys(PAYLOAD_RULES).sort()).toEqual([...HANDLED_EVENT_TYPES].sort());
  });

  it.each([...HANDLED_EVENT_TYPES])('%s: ví dụ trong contracts qua', (eventType) => {
    expect(() => checkPayload(example(eventType))).not.toThrow();
  });

  it.each([...HANDLED_EVENT_TYPES])(
    '%s: mỗi quy tắc khớp schema (required, cùng kiểu, enum nằm trong hợp đồng)',
    (eventType) => {
      const schema = payloadSchema(eventType);
      for (const rule of PAYLOAD_RULES[eventType]) {
        const prop = schema.properties?.[rule.field];
        expect({ field: rule.field, required: schema.required?.includes(rule.field) }).toEqual({
          field: rule.field,
          required: true,
        });
        expect(prop).toBeDefined();
        if (rule.kind === 'uuid') expect([prop?.type, prop?.format]).toEqual(['string', 'uuid']);
        if (rule.kind === 'text') expect(prop?.type).toBe('string');
        if (rule.kind === 'positiveInt') {
          expect(prop?.type).toBe('integer');
          expect(prop?.minimum ?? 0).toBeGreaterThanOrEqual(1);
        }
        if (rule.kind === 'enum') expect(prop?.enum).toEqual(expect.arrayContaining(rule.values));
      }
    },
  );

  it.each<[string, Payload, string]>([
    ['payment.deposited', { tenantId: undefined }, 'tenantId'],
    ['payment.deposited', { amountVnd: 'abc' }, 'amountVnd'],
    ['payment.deposited', { amountVnd: 0 }, 'amountVnd'],
    ['payment.deposited', { amountVnd: 1.5 }, 'amountVnd'],
    ['payment.deposited', { depositId: 'abc' }, 'depositId'],
    ['rental.viewing-cancelled', { reason: 'XYZ' }, 'reason'],
    ['rental.deposit-released', { trigger: 'MANUAL' }, 'trigger'],
    ['identity.registered', { fullName: '' }, 'fullName'],
    ['payment.refund-rejected', { reason: 42 }, 'reason'],
  ])('%s với %j -> NonRetryableEventError nêu trường %s', (eventType, over, field) => {
    const run = () => checkPayload(withPayload(eventType, over));
    expect(run).toThrow(NonRetryableEventError);
    expect(run).toThrow(field);
  });

  it('gom mọi lỗi trong một thông báo', () => {
    const run = () =>
      checkPayload(withPayload('payment.deposited', { tenantId: 'x', amountVnd: -1 }));
    expect(run).toThrow(/tenantId.*amountVnd|amountVnd.*tenantId/);
  });

  it('bỏ qua trường lạ (bên phát thêm trường không bắt buộc)', () => {
    expect(() =>
      checkPayload(withPayload('payment.deposited', { newOptionalField: 'x', note: 1 })),
    ).not.toThrow();
  });

  it('payload không phải object -> NonRetryableEventError', () => {
    const e = { ...example('payment.deposited'), payload: null as unknown as Payload };
    expect(() => checkPayload(e)).toThrow(NonRetryableEventError);
  });

  it('loại không có quy tắc -> NonRetryableEventError', () => {
    const e = { ...example('payment.deposited'), eventType: 'payment.unknown' };
    expect(() => checkPayload(e)).toThrow(NonRetryableEventError);
  });
});
