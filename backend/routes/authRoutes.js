const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { verifyToken } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/security');

const loginLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });

// Login route
router.post('/login', loginLimiter, authController.login);

// Verify token route
router.get('/verify', verifyToken, authController.verifyToken);

// Logout route
router.post('/logout', verifyToken, authController.logout);

module.exports = router;
