import { cloudRequest } from './request';

export function createOrder(data) {
  return cloudRequest('order.create', data);
}
