function announcementReadIds(user) {
  if (!Array.isArray(user?.announcementReadIds)) return [];
  return [...new Set(user.announcementReadIds.filter((id) => typeof id === 'string' && id))];
}

function isAnnouncementUnread(user, announcementId) {
  return !announcementReadIds(user).includes(announcementId);
}

function addAnnouncementReadId(user, announcementId) {
  const ids = announcementReadIds(user);
  if (!ids.includes(announcementId)) ids.push(announcementId);
  return ids;
}

module.exports = { announcementReadIds, isAnnouncementUnread, addAnnouncementReadId };
