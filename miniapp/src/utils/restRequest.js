import { API_BASE_URL } from '../config/env';

export function request(options) {
  const token = uni.getStorageSync('token');
  return new Promise((resolve, reject) => {
    uni.request({
      url: API_BASE_URL + options.url,
      method: options.method || 'GET',
      data: options.data || {},
      header: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      success: (res) => {
        const body = res.data || {};
        if (res.statusCode === 401 || res.statusCode === 403 || body.code === 401 || body.code === 403) {
          uni.removeStorageSync('token');
          uni.showToast({ title: '登录已失效，请重新登录', icon: 'none' });
          setTimeout(() => uni.reLaunch({ url: '/pages/login/index' }), 500);
          reject(body);
        } else if (body.code === 0) {
          resolve(body.data);
        } else {
          uni.showToast({ title: body.message || '请求失败', icon: 'none' });
          reject(body);
        }
      },
      fail: (error) => {
        uni.showToast({ title: '网络连接失败，请检查服务是否启动', icon: 'none' });
        reject(error);
      }
    });
  });
}

export const api = {
  sendCode: (data) => request({ url: '/auth/sms-code', method: 'POST', data }),
  login: (data) => request({ url: '/auth/login', method: 'POST', data }),
  register: (data) => request({ url: '/auth/register', method: 'POST', data }),
  me: () => request({ url: '/users/me' }),
  updateMe: (data) => request({ url: '/users/me', method: 'PUT', data }),
  buildings: () => request({ url: '/dorms/buildings' }),
  rooms: (id) => request({ url: `/dorms/buildings/${id}/rooms` }),
  availableOrders: (floorNo) => request({ url: `/orders/available${floorNo === undefined ? '' : `?floorNo=${floorNo}`}` }),
  createOrder: (data) => request({ url: '/orders', method: 'POST', data }),
  orderDetail: (id) => request({ url: `/orders/${id}` }),
  acceptOrder: (id) => request({ url: `/orders/${id}/accept`, method: 'POST' }),
  completeOrder: (id) => request({ url: `/orders/${id}/complete`, method: 'POST' }),
  expireOrder: (id) => request({ url: `/orders/${id}/expire`, method: 'POST' }),
  myPublished: () => request({ url: '/orders/mine/published' }),
  myReceived: () => request({ url: '/orders/mine/received' }),
  complaint: (data) => request({ url: '/complaints', method: 'POST', data }),
  contributionRecords: () => request({ url: '/contributions/records' }),
  quotaRecords: () => request({ url: '/quotas/records' }),
  announcements: () => request({ url: '/announcements' }),
  adminOrders: (query = '') => request({ url: `/admin/orders${query}` }),
  adminComplaints: () => request({ url: '/admin/complaints' }),
  reviewComplaint: (data) => request({ url: '/admin/complaints/review', method: 'POST', data }),
  adminUsers: (keyword = '') => request({ url: `/admin/users?keyword=${keyword}` }),
  superStats: () => request({ url: '/super-admin/statistics' }),
  superAccounts: (keyword = '') => request({ url: `/super-admin/accounts?keyword=${keyword}` }),
  superLogs: () => request({ url: '/super-admin/logs' }),
  superContributionRules: () => request({ url: '/super-admin/rules/contribution' }),
  superQuotaRules: () => request({ url: '/super-admin/rules/quota' }),
  superConfigs: () => request({ url: '/super-admin/configs' })
};
