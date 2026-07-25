const assert = require('assert');
const { login } = require('../services/auth');
const { completeProfile } = require('../services/profile');

function loginDb(existingUser) {
  const state = { removedId: null };
  const users = {
    where: () => ({ limit: () => ({ get: async () => ({ data: existingUser ? [existingUser] : [] }) }) }),
    doc: (id) => ({ remove: async () => { state.removedId = id; } })
  };
  return { db: { collection: () => users }, state };
}

function profileDb() {
  const state = { added: null };
  const collections = {
    dormBuildings: {
      where: () => ({ limit: () => ({ get: async () => ({ data: [{ buildingId: 'B01', buildingNo: 1, buildingName: '1号楼', enabled: true }] }) }) })
    },
    dormRooms: {
      where: () => ({ limit: () => ({ get: async () => ({ data: [{ roomId: 'B01-F01-R01', floorNo: 1, doorplateNo: 1, roomNo: '01', enabled: true }] }) }) })
    },
    users: {
      add: async ({ data }) => { state.added = data; return { _id: 'new-user-id' }; },
      where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) })
    }
  };
  return {
    db: {
      collection: (name) => collections[name],
      command: { set: (value) => value },
      serverDate: () => new Date('2026-07-21T16:00:00.000Z')
    },
    state
  };
}

async function run() {
  const firstLogin = loginDb(null);
  const pending = await login({ db: firstLogin.db, openid: 'server-openid' });
  assert.strictEqual(pending.data.needsProfile, true);
  assert.strictEqual(pending.data.profile.id, null);

  const legacy = loginDb({ _id: 'legacy-id', role: 'USER', accountStatus: 'ACTIVE', profileCompleted: false });
  await login({ db: legacy.db, openid: 'server-openid' });
  assert.strictEqual(legacy.state.removedId, 'legacy-id');

  const valid = profileDb();
  const result = await completeProfile({
    db: valid.db,
    user: null,
    openid: 'server-openid',
    data: {
      openid: 'forged-openid',
      realName: '张三',
      studentNo: '20260001',
      dormBuildingId: 'B01',
      floorNo: 1,
      dormRoomId: 'B01-F01-R01'
    }
  });
  assert.strictEqual(result.code, 0);
  assert.strictEqual(valid.state.added.openid, 'server-openid');
  assert.strictEqual(valid.state.added.profileCompleted, true);

  const invalid = profileDb();
  await assert.rejects(
    completeProfile({ db: invalid.db, user: null, openid: 'server-openid', data: {
      realName: '张三', studentNo: '123', dormBuildingId: 'B01', floorNo: 1, dormRoomId: 'B01-F01-R01'
    } }),
    (error) => error.code === 'VALIDATION_ERROR'
  );
  assert.strictEqual(invalid.state.added, null);
  console.log('registration lifecycle tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
