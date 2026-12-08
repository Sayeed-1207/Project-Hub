const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');
const { verifyToken } = require('../middleware/auth');

// Every messenger route strictly requires a valid JWT token
router.use(verifyToken);

// Conversations & users
router.get('/conversations', messageController.getConversations);
router.post('/conversations', messageController.startOrGetConversation);
router.get('/conversations/:conversationId', messageController.getMessages);
router.post('/conversations/:conversationId', messageController.sendMessage);
router.patch('/conversations/:conversationId/read', messageController.markConversationRead);

// Unread count, user search, message deletion
router.get('/unread-count', messageController.getUnreadCount);
router.get('/users', messageController.searchUsers);
router.delete('/:messageId', messageController.deleteMessage);

module.exports = router;
