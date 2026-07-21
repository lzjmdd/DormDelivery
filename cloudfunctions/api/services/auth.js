const { ROLES, assertActive } = require('../common/permissions');
const { ok, fail } = require('../common/response');
const { toClientUser } = require('../common/users');

async function login({ db, openid }) {
  if (!openid) throw fail('UNAUTHORIZED', '无法获取微信 OpenID');
  const users = db.collection('users');
  const existing = await users.where({ openid }).limit(1).get();
  let user = existing.data[0];

  if (!user) {
    return ok({ profile: pendingProfile(), needsProfile: true });
  }

  // Remove legacy active USER records that were created before profile completion.
  if (user.role === ROLES.USER && user.accountStatus === 'ACTIVE' && !user.profileCompleted) {
    await users.doc(user._id).remove();
    return ok({ profile: pendingProfile(), needsProfile: true });
  }

  assertActive(user);
  return ok({ profile: toClientUser(user), needsProfile: !user.profileCompleted });
}

function pendingProfile() {
  return toClientUser({
    _id: null,
    role: ROLES.USER,
    accountStatus: 'ACTIVE',
    profileCompleted: false,
    dormSnapshot: {},
    locks: {}
  });
}

module.exports = { login, pendingProfile };
