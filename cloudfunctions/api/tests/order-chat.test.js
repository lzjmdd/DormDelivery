const assert = require('assert');
const {
  isOrderParticipant,
  normalizeMessagePayload,
  messageDocumentId
} = require('../services/orderChat');
const {
  chatReadField,
  hasUnreadChat
} = require('../common/chatNotifications');

const order = { publisherId: 'publisher-1', receiverId: 'receiver-1' };
assert.strictEqual(isOrderParticipant(order, 'publisher-1'), true);
assert.strictEqual(isOrderParticipant(order, 'receiver-1'), true);
assert.strictEqual(isOrderParticipant(order, 'other-user'), false);
assert.strictEqual(isOrderParticipant({ publisherId: 'publisher-1', receiverId: null }, 'publisher-1'), false);

assert.deepStrictEqual(normalizeMessagePayload({
  type: 'TEXT',
  text: '  你好  ',
  clientMessageId: 'client-1'
}), {
  type: 'TEXT',
  text: '  你好  ',
  imageFileId: '',
  clientMessageId: 'client-1'
});

assert.deepStrictEqual(normalizeMessagePayload({
  type: 'TEXT',
  text: '\n第二行内容',
  clientMessageId: 'client-leading-newline'
}), {
  type: 'TEXT',
  text: '\n第二行内容',
  imageFileId: '',
  clientMessageId: 'client-leading-newline'
});

assert.deepStrictEqual(normalizeMessagePayload({
  type: 'IMAGE',
  imageFileId: 'cloud://env.bucket/order-messages/a.jpg',
  clientMessageId: 'client-2'
}), {
  type: 'IMAGE',
  text: '',
  imageFileId: 'cloud://env.bucket/order-messages/a.jpg',
  clientMessageId: 'client-2'
});

assert.throws(() => normalizeMessagePayload({
  type: 'IMAGE',
  imageFileId: 'wxfile://tmp/a.jpg',
  clientMessageId: 'client-3'
}));
assert.throws(() => normalizeMessagePayload({
  type: 'TEXT',
  text: ' \n ',
  clientMessageId: 'client-4'
}));

const firstOrderMessageId = messageDocumentId('order-1', 'publisher-1', 'request-1');
assert.strictEqual(firstOrderMessageId, messageDocumentId('order-1', 'publisher-1', 'request-1'));
assert.notStrictEqual(firstOrderMessageId, messageDocumentId('order-2', 'publisher-1', 'request-1'));
assert.notStrictEqual(firstOrderMessageId, messageDocumentId('order-1', 'receiver-1', 'request-1'));

const messageAt = new Date('2026-07-24T08:30:00.000Z');
const beforeMessage = new Date('2026-07-24T08:29:00.000Z');
const afterMessage = new Date('2026-07-24T08:31:00.000Z');
assert.strictEqual(chatReadField(order, 'publisher-1'), 'publisherChatReadAt');
assert.strictEqual(chatReadField(order, 'receiver-1'), 'receiverChatReadAt');
assert.strictEqual(chatReadField(order, 'other-user'), null);
assert.strictEqual(hasUnreadChat({
  ...order,
  chatLastMessageAt: messageAt,
  chatLastSenderId: 'receiver-1',
  publisherChatReadAt: beforeMessage
}, 'publisher-1'), true);
assert.strictEqual(hasUnreadChat({
  ...order,
  chatLastMessageAt: messageAt,
  chatLastSenderId: 'receiver-1',
  publisherChatReadAt: afterMessage
}, 'publisher-1'), false);
assert.strictEqual(hasUnreadChat({
  ...order,
  chatLastMessageAt: messageAt,
  chatLastSenderId: 'publisher-1',
  publisherChatReadAt: beforeMessage
}, 'publisher-1'), false);
assert.strictEqual(hasUnreadChat({
  ...order,
  chatLastMessageAt: messageAt,
  chatLastSenderId: 'publisher-1',
  receiverChatReadAt: null
}, 'receiver-1'), true);

console.log('order chat tests passed');
