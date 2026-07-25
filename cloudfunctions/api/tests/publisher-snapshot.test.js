const assert = require('assert');
const { userOrderSnapshot, syncUserBusinessSnapshots } = require('../common/orderSnapshots');

function createDb(collections) {
  const updates = [];
  return {
    command: {
      set(value) {
        return { $set: value };
      }
    },
    collection(name) {
      return {
        where(condition) {
          const entries = collections[name] || [];
          const matches = entries.filter((entry) => Object.entries(condition).every(([key, value]) => entry[key] === value));
          return {
            limit(size) {
              return {
                skip(offset) {
                  return {
                    async get() {
                      return { data: matches.slice(offset, offset + size) };
                    }
                  };
                }
              };
            }
          };
        },
        doc(id) {
          return {
            async update({ data }) {
              updates.push({ collection: name, id, data });
            }
          };
        }
      };
    },
    updates
  };
}

async function run() {
  const user = {
    _id: 'user-1',
    realName: '张一',
    dormSnapshot: {
      buildingId: 'B09',
      buildingNo: 9,
      buildingName: '9号楼',
      roomId: 'B09-F07-R01',
      floorNo: 7,
      doorplateNo: '28',
      roomNo: '728',
      fullRoomLabel: '9号楼 7层 728室'
    }
  };
  const snapshot = userOrderSnapshot(user);
  assert.strictEqual(snapshot.displayName, '张一');
  assert.strictEqual(snapshot.buildingName, '9号楼');
  assert.strictEqual(snapshot.floorNo, 7);

  const orders = Array.from({ length: 205 }, (_, index) => ({
    _id: `order-${index}`,
    publisherId: index === 204 ? 'another-user' : 'user-1',
    receiverId: index < 2 ? 'user-1' : 'another-user',
    status: index === 0 ? 'WAITING' : 'COMPLETED',
    withdrawn: false
  }));
  const complaints = [
    { _id: 'complaint-1', complainantId: 'user-1', respondentId: 'other', reviewerId: null, orderSnapshot: null },
    { _id: 'complaint-2', complainantId: 'other', respondentId: 'user-1', reviewerId: 'user-1',
      orderSnapshot: { orderNo: 'DD001', publisherSnapshot: { displayName: '旧姓名' } } }
  ];
  const db = createDb({ orders, complaints });
  const counts = await syncUserBusinessSnapshots(db, user);

  assert.deepStrictEqual(counts, {
    publishedOrders: 204,
    receivedOrders: 2,
    submittedComplaints: 1,
    receivedComplaints: 1,
    reviewedComplaints: 1
  });
  const publishedUpdates = db.updates.filter((item) => item.collection === 'orders' && item.data.publisherSnapshot);
  assert.strictEqual(publishedUpdates.length, 204);
  assert.deepStrictEqual(publishedUpdates[0].data.publisherSnapshot, { $set: snapshot });
  assert.strictEqual(publishedUpdates[0].data.buildingId, 'B09');
  assert.ok(publishedUpdates.slice(1).every((item) => item.data.buildingId === undefined));
  const complaintPartyUpdates = db.updates.filter((item) => item.collection === 'complaints' && item.data.orderSnapshot);
  assert.strictEqual(complaintPartyUpdates.length, 2);
  assert.strictEqual(complaintPartyUpdates[0].data.orderSnapshot.$set.publisherSnapshot.displayName, '张一');
  assert.strictEqual(complaintPartyUpdates[1].data.orderSnapshot.$set.receiverSnapshot.displayName, '张一');
  const reviewerUpdate = db.updates.find((item) => item.data.reviewerName);
  assert.strictEqual(reviewerUpdate.data.reviewerName, '张一');
  console.log('publisher snapshot tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
