const assert = require('assert');
const {
  contributionUnreadFields,
  markContributionRecordsRead
} = require('../common/contributionNotifications');

function createDb(user) {
  const state = { user: { ...user } };
  return {
    state,
    collection(name) {
      assert.strictEqual(name, 'users');
      return {
        doc(id) {
          assert.strictEqual(id, state.user._id);
          return {
            async get() {
              return { data: { ...state.user } };
            },
            async update({ data }) {
              Object.assign(state.user, data);
            }
          };
        }
      };
    }
  };
}

async function run() {
  const changedAt = new Date('2026-07-24T08:00:00.000Z');
  assert.deepStrictEqual(contributionUnreadFields(60, 60, changedAt), {});
  assert.deepStrictEqual(contributionUnreadFields(60, 68, changedAt), {
    contributionRecordsUnread: true,
    contributionRecordsUnreadAt: changedAt
  });

  const db = createDb({
    _id: 'user-1',
    contributionRecordsUnread: true,
    contributionRecordsUnreadAt: new Date('2026-07-24T07:59:00.000Z')
  });
  const cleared = await markContributionRecordsRead(db, 'user-1');
  assert.strictEqual(cleared, true);
  assert.strictEqual(db.state.user.contributionRecordsUnread, false);
  assert.ok(db.state.user.contributionRecordsReadAt instanceof Date);
  console.log('contribution notification tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
