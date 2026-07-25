const assert = require('node:assert/strict');
const { generateOrderNo, isDuplicateWriteError, createWithOrderNoRetry } = require('../services/orderNumber');

async function run() {
  let tick = 1000;
  const generated = new Set();
  for (let index = 0; index < 1000; index += 1) {
    generated.add(generateOrderNo(() => tick++, () => 0.123456789));
  }
  assert.equal(generated.size, 1000, '连续生成的订单编号必须不同');
  assert.match([...generated][0], /^DD\d+[0-9A-Z]{5}$/, '订单编号格式必须保持不变');

  assert.equal(isDuplicateWriteError({ code: 'DATABASE_DUPLICATE_WRITE' }), true);
  assert.equal(isDuplicateWriteError(new Error('E11000 duplicate key error index: order_no_unique')), true);
  assert.equal(isDuplicateWriteError(new Error('network timeout')), false);

  const numbers = ['DD1000AAAAA', 'DD1000BBBBB'];
  let attempts = 0;
  let quota = 5;
  const retried = await createWithOrderNoRetry({
    generate: () => numbers[attempts],
    findExisting: async () => null,
    attemptCreate: async (orderNo) => {
      attempts += 1;
      if (attempts === 1) {
        const error = new Error('index key duplicate');
        error.code = 'DATABASE_DUPLICATE_WRITE';
        throw error;
      }
      quota -= 1;
      return { orderNo };
    }
  });
  assert.equal(retried.orderNo, 'DD1000BBBBB');
  assert.equal(attempts, 2, '编号冲突后应重新生成并重试');
  assert.equal(quota, 4, '失败尝试不得重复扣减发单次数');

  attempts = 0;
  quota = 5;
  const duplicateRequest = await createWithOrderNoRetry({
    generate: () => 'DD1000AAAAA',
    findExisting: async () => ({ orderId: 'existing-order', duplicate: true }),
    attemptCreate: async () => {
      attempts += 1;
      const error = new Error('duplicate key');
      error.code = 'DATABASE_DUPLICATE_WRITE';
      throw error;
    }
  });
  assert.deepEqual(duplicateRequest, { orderId: 'existing-order', duplicate: true });
  assert.equal(attempts, 1, '相同请求应直接返回已存在订单');
  assert.equal(quota, 5, '幂等重复请求不得扣减发单次数');

  let exhaustedAttempts = 0;
  await assert.rejects(() => createWithOrderNoRetry({
    generate: () => 'DD1000AAAAA',
    findExisting: async () => null,
    attemptCreate: async () => {
      exhaustedAttempts += 1;
      const error = new Error('duplicate key');
      error.code = 'DATABASE_DUPLICATE_WRITE';
      throw error;
    }
  }), (error) => error.code === 'ORDER_NO_GENERATION_FAILED');
  assert.equal(exhaustedAttempts, 3, '编号冲突最多重试三次');

  console.log('order number tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
