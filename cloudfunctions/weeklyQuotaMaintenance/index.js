const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const API_FUNCTION = process.env.MAINTENANCE_API_FUNCTION || 'api';

exports.main = async () => {
  const startedAt = new Date();
  const response = await cloud.callFunction({
    name: API_FUNCTION,
    data: {
      action: 'maintenance.runWeeklySettlement',
      source: 'weeklyQuotaMaintenance',
      data: {}
    }
  });
  const result = response.result;
  if (!result || result.code !== 0) {
    throw new Error(result?.message || 'weekly contribution maintenance api returned an error');
  }
  const finishedAt = new Date();
  const output = {
    ok: true,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    ...result.data
  };
  console.log('weekly contribution maintenance completed', output);
  return output;
};
