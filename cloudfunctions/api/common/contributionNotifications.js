function contributionUnreadFields(beforeValue, afterValue, changedAt) {
  if (Number(beforeValue) === Number(afterValue)) return {};
  return {
    contributionRecordsUnread: true,
    contributionRecordsUnreadAt: changedAt
  };
}

async function markContributionRecordsRead(db, userId) {
  const now = new Date();
  await db.collection('users').doc(userId).update({
    data: {
      contributionRecordsUnread: false,
      contributionRecordsReadAt: now,
      updatedAt: now
    }
  });
  return true;
}

module.exports = { contributionUnreadFields, markContributionRecordsRead };
