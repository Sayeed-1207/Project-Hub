const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const KEY_SALT = Buffer.from('ProjectHub-Private-Messenger-v1', 'utf8');

/**
 * Returns the 32-byte master key from MESSAGE_ENCRYPTION_KEY (hex) or derives one from JWT_SECRET.
 */
function getMasterKey() {
    const envKey = process.env.MESSAGE_ENCRYPTION_KEY;
    if (envKey && /^[0-9a-fA-F]{64}$/.test(envKey.trim())) {
        return Buffer.from(envKey.trim(), 'hex');
    }
    const fallbackSecret = process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-in-production';
    return crypto.createHash('sha256').update(`msg-master:${fallbackSecret}`).digest();
}

/**
 * Derives a unique 256-bit AES key bound to the exact conversation and sorted participant IDs.
 */
function deriveConversationKey(conversationId, user1Id, user2Id) {
    const lowId = Math.min(Number(user1Id), Number(user2Id));
    const highId = Math.max(Number(user1Id), Number(user2Id));
    const info = Buffer.from(`conv:${conversationId}:u${lowId}:u${highId}`, 'utf8');
    return Buffer.from(crypto.hkdfSync('sha256', getMasterKey(), KEY_SALT, info, 32));
}

function buildAad(conversationId, senderId, receiverId) {
    return Buffer.from(`conv:${conversationId}:sender:${senderId}:receiver:${receiverId}`, 'utf8');
}

/**
 * Encrypts a plaintext message using AES-256-GCM bound to conversation and participants.
 */
function encryptMessage(plaintext, { conversationId, user1Id, user2Id, senderId, receiverId }) {
    const key = deriveConversationKey(conversationId, user1Id, user2Id);
    const iv = crypto.randomBytes(IV_LENGTH);
    const aad = buildAad(conversationId, senderId, receiverId);

    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    cipher.setAAD(aad);

    const encrypted = Buffer.concat([
        cipher.update(String(plaintext), 'utf8'),
        cipher.final()
    ]);
    const authTag = cipher.getAuthTag();

    return {
        encrypted_content: encrypted.toString('base64'),
        iv: iv.toString('base64'),
        auth_tag: authTag.toString('base64')
    };
}

/**
 * Decrypts an AES-256-GCM encrypted message and verifies integrity/authenticity.
 */
function decryptMessage({ encrypted_content, iv, auth_tag }, { conversationId, user1Id, user2Id, senderId, receiverId }) {
    const key = deriveConversationKey(conversationId, user1Id, user2Id);
    const ivBuf = Buffer.from(iv, 'base64');
    const tagBuf = Buffer.from(auth_tag, 'base64');
    const aad = buildAad(conversationId, senderId, receiverId);

    const decipher = crypto.createDecipheriv(ALGORITHM, key, ivBuf);
    decipher.setAAD(aad);
    decipher.setAuthTag(tagBuf);

    const decrypted = Buffer.concat([
        decipher.update(Buffer.from(encrypted_content, 'base64')),
        decipher.final()
    ]);
    return decrypted.toString('utf8');
}

module.exports = {
    encryptMessage,
    decryptMessage
};
