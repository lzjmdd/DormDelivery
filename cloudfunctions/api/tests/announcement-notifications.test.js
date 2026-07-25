const assert = require('assert');
const {
  announcementReadIds,
  isAnnouncementUnread,
  addAnnouncementReadId
} = require('../common/announcementNotifications');

const user = {
  announcementReadIds: ['notice-1', 'notice-1', '', null]
};

assert.deepStrictEqual(announcementReadIds(user), ['notice-1']);
assert.strictEqual(isAnnouncementUnread(user, 'notice-1'), false);
assert.strictEqual(isAnnouncementUnread(user, 'notice-2'), true);
assert.deepStrictEqual(addAnnouncementReadId(user, 'notice-2'), ['notice-1', 'notice-2']);
assert.deepStrictEqual(addAnnouncementReadId(user, 'notice-1'), ['notice-1']);
assert.deepStrictEqual(announcementReadIds({}), []);

console.log('announcement notification tests passed');
