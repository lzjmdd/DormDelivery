const assert = require('assert');
const { nonNegativeInteger } = require('../common/pagination');
const { normalizedTimeLimitMinutes, orderIdFrom } = require('../services/orders');

assert.strictEqual(nonNegativeInteger(undefined), 0);
assert.strictEqual(nonNegativeInteger('2'), 2);
assert.strictEqual(nonNegativeInteger(-1), 0);
assert.strictEqual(nonNegativeInteger(1.5), 0);
assert.strictEqual(nonNegativeInteger('invalid'), 0);

assert.strictEqual(normalizedTimeLimitMinutes(undefined), 10);
assert.strictEqual(normalizedTimeLimitMinutes('invalid'), 10);
assert.strictEqual(normalizedTimeLimitMinutes(15), 15);
assert.strictEqual(normalizedTimeLimitMinutes(720), 720);

assert.strictEqual(orderIdFrom({ orderId: ' order-1 ' }), 'order-1');
assert.throws(() => orderIdFrom({ orderId: {} }), (error) => error?.code === 'INVALID_ORDER_ID');
assert.throws(() => orderIdFrom({}), (error) => error?.code === 'INVALID_ORDER_ID');

console.log('validation tests passed');
