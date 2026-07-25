const assert = require('assert');
const {
  unreadPublishedOrderCount,
  actualUnreadPublishedOrderCount,
  markPublisherStatusUnread,
  markPublisherStatusRead
} = require('../common/orderNotifications');

function createTransactionDb(initialOrder, initialUser) {
  const state = {
    order: { ...initialOrder },
    user: { ...initialUser }
  };
  const transaction = {
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'orders' && id === state.order._id) return { data: { ...state.order } };
              if (name === 'users' && id === state.user._id) return { data: { ...state.user } };
              return { data: null };
            },
            async update({ data }) {
              if (name === 'orders' && id === state.order._id) Object.assign(state.order, data);
              if (name === 'users' && id === state.user._id) Object.assign(state.user, data);
            }
          };
        }
      };
    }
  };
  return {
    state,
    transaction,
    async runTransaction(callback) {
      return callback(transaction);
    }
  };
}

async function run() {
  const now = new Date('2026-07-24T08:00:00.000Z');
  assert.strictEqual(unreadPublishedOrderCount({}), 0);
  assert.strictEqual(unreadPublishedOrderCount({ unreadPublishedOrderCount: 2 }), 2);
  const orderPages = [
    [
      { publisherId: 'publisher-1', publisherStatusUnread: true },
      { publisherId: 'publisher-1', publisherStatusUnread: false }
    ]
  ];
  const countDb = {
    collection(name) {
      assert.strictEqual(name, 'orders');
      return {
        where(condition) {
          assert.deepStrictEqual(condition, { publisherId: 'publisher-1' });
          return {
            skip(offset) {
              return {
                limit(size) {
                  assert.strictEqual(size, 100);
                  return { async get() { return { data: orderPages[offset / 100] || [] }; } };
                }
              };
            }
          };
        }
      };
    }
  };
  assert.strictEqual(await actualUnreadPublishedOrderCount(countDb, 'publisher-1'), 1);

  const firstDb = createTransactionDb(
    { _id: 'order-1', publisherId: 'publisher-1', publisherStatusUnread: false },
    { _id: 'publisher-1', unreadPublishedOrderCount: 0 }
  );
  const deliveringFields = await markPublisherStatusUnread(firstDb.transaction, firstDb.state.order, 'DELIVERING', now);
  assert.strictEqual(deliveringFields.publisherStatusUnread, true);
  assert.strictEqual(deliveringFields.publisherStatusUnreadStatus, 'DELIVERING');
  assert.strictEqual(firstDb.state.user.unreadPublishedOrderCount, 1);

  Object.assign(firstDb.state.order, deliveringFields);
  const completedFields = await markPublisherStatusUnread(firstDb.transaction, firstDb.state.order, 'COMPLETED', now);
  assert.strictEqual(completedFields.publisherStatusUnreadStatus, 'COMPLETED');
  assert.strictEqual(firstDb.state.user.unreadPublishedOrderCount, 1, '同一未读订单状态再次变化时不能重复计数');

  Object.assign(firstDb.state.order, completedFields);
  const readOrder = await markPublisherStatusRead(firstDb, 'publisher-1', 'order-1', now);
  assert.strictEqual(readOrder.publisherStatusUnread, false);
  assert.strictEqual(firstDb.state.order.publisherStatusUnread, false);
  assert.strictEqual(firstDb.state.user.unreadPublishedOrderCount, 0);

  await markPublisherStatusRead(firstDb, 'publisher-1', 'order-1', now);
  assert.strictEqual(firstDb.state.user.unreadPublishedOrderCount, 0, '重复查看不能将未读数减为负数');
  console.log('order notification tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
