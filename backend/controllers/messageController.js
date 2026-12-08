const db = require('../config/db');
const { encryptMessage, decryptMessage } = require('../utils/messageCrypto');

function normalizePair(a, b) {
    const idA = Number(a);
    const idB = Number(b);
    return idA < idB ? [idA, idB] : [idB, idA];
}

function isParticipant(conversation, userId) {
    const uid = Number(userId);
    return Number(conversation.user1_id) === uid || Number(conversation.user2_id) === uid;
}

async function canAccessProjectForChat(projectId, userId) {
    if (!projectId) return { ok: true, project: null };
    const [projects] = await db.query(
        'SELECT id, name, user_id, privacy, organization FROM projects WHERE id = ?',
        [projectId]
    );
    if (projects.length === 0) {
        return { ok: false, status: 404, message: 'Project not found' };
    }
    const project = projects[0];
    if (project.privacy === 'public' || Number(project.user_id) === Number(userId)) {
        return { ok: true, project };
    }
    if (project.privacy === 'organization' && project.organization) {
        const [users] = await db.query('SELECT organization FROM users WHERE id = ?', [userId]);
        if (users.length > 0 && users[0].organization === project.organization) {
            return { ok: true, project };
        }
    }
    return { ok: false, status: 403, message: 'Access denied to this project' };
}

function safeDecryptRow(row, conv) {
    try {
        return decryptMessage(
            {
                encrypted_content: row.encrypted_content,
                iv: row.iv,
                auth_tag: row.auth_tag
            },
            {
                conversationId: conv.id,
                user1Id: conv.user1_id,
                user2Id: conv.user2_id,
                senderId: row.sender_id,
                receiverId: row.receiver_id
            }
        );
    } catch (err) {
        console.error(`Failed to decrypt message ${row.id}:`, err.message);
        return '[Encrypted message could not be decrypted]';
    }
}

// Get all private conversations for the authenticated user
exports.getConversations = async (req, res) => {
    try {
        const currentUserId = Number(req.user.userId);

        const [rows] = await db.query(
            `SELECT c.id, c.user1_id, c.user2_id, c.project_id, c.created_at, c.updated_at,
                    p.name AS project_name,
                    other_u.id AS other_user_id,
                    other_u.username AS other_username,
                    other_u.name AS other_name,
                    other_u.position AS other_position,
                    other_u.organization AS other_organization,
                    (SELECT COUNT(*) FROM messages m_unread
                     WHERE m_unread.conversation_id = c.id
                       AND m_unread.receiver_id = ?
                       AND m_unread.is_read = FALSE) AS unread_count
             FROM conversations c
             JOIN users other_u
               ON other_u.id = CASE WHEN c.user1_id = ? THEN c.user2_id ELSE c.user1_id END
             LEFT JOIN projects p ON c.project_id = p.id
             WHERE c.user1_id = ? OR c.user2_id = ?
             ORDER BY c.updated_at DESC`,
            [currentUserId, currentUserId, currentUserId, currentUserId]
        );

        // Fetch and decrypt only the latest message for each conversation the user participates in
        const conversations = await Promise.all(
            rows.map(async (conv) => {
                const [lastRows] = await db.query(
                    `SELECT id, sender_id, receiver_id, encrypted_content, iv, auth_tag, is_read, created_at
                     FROM messages
                     WHERE conversation_id = ?
                     ORDER BY id DESC
                     LIMIT 1`,
                    [conv.id]
                );

                let lastMessage = null;
                if (lastRows.length > 0) {
                    const last = lastRows[0];
                    lastMessage = {
                        id: last.id,
                        sender_id: last.sender_id,
                        receiver_id: last.receiver_id,
                        content: safeDecryptRow(last, conv),
                        is_read: Boolean(last.is_read),
                        created_at: last.created_at
                    };
                }

                return {
                    id: conv.id,
                    project_id: conv.project_id,
                    project_name: conv.project_name,
                    unread_count: conv.unread_count,
                    updated_at: conv.updated_at,
                    other_user: {
                        id: conv.other_user_id,
                        username: conv.other_username,
                        name: conv.other_name,
                        position: conv.other_position,
                        organization: conv.other_organization
                    },
                    last_message: lastMessage
                };
            })
        );

        res.json({ success: true, data: conversations });
    } catch (error) {
        console.error('Error fetching conversations:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching conversations',
            error: error.message
        });
    }
};

// Start or fetch a private 1-on-1 conversation with another user
exports.startOrGetConversation = async (req, res) => {
    try {
        const currentUserId = Number(req.user.userId);
        const { recipientId, projectId = null } = req.body;

        const targetId = Number(recipientId);
        if (!targetId || Number.isNaN(targetId)) {
            return res.status(400).json({
                success: false,
                message: 'Valid recipientId is required'
            });
        }

        if (targetId === currentUserId) {
            return res.status(400).json({
                success: false,
                message: 'You cannot start a conversation with yourself'
            });
        }

        const [recipients] = await db.query(
            'SELECT id, username, name, position, organization FROM users WHERE id = ?',
            [targetId]
        );
        if (recipients.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Recipient user not found'
            });
        }

        const parsedProjectId = projectId ? Number(projectId) : null;
        if (parsedProjectId) {
            const access = await canAccessProjectForChat(parsedProjectId, currentUserId);
            if (!access.ok) {
                return res.status(access.status).json({
                    success: false,
                    message: access.message
                });
            }
        }

        const [user1Id, user2Id] = normalizePair(currentUserId, targetId);

        const [existing] = await db.query(
            'SELECT * FROM conversations WHERE user1_id = ? AND user2_id = ?',
            [user1Id, user2Id]
        );

        let conversationId;
        if (existing.length > 0) {
            conversationId = existing[0].id;
            if (parsedProjectId && existing[0].project_id !== parsedProjectId) {
                await db.query(
                    'UPDATE conversations SET project_id = ? WHERE id = ?',
                    [parsedProjectId, conversationId]
                );
            }
        } else {
            const [insertResult] = await db.query(
                'INSERT INTO conversations (user1_id, user2_id, project_id) VALUES (?, ?, ?)',
                [user1Id, user2Id, parsedProjectId]
            );
            conversationId = insertResult.insertId;
        }

        let projectName = null;
        const effectiveProjectId = parsedProjectId || (existing[0]?.project_id ?? null);
        if (effectiveProjectId) {
            const [projRows] = await db.query('SELECT name FROM projects WHERE id = ?', [effectiveProjectId]);
            projectName = projRows[0]?.name || null;
        }

        res.status(existing.length > 0 ? 200 : 201).json({
            success: true,
            data: {
                id: conversationId,
                project_id: effectiveProjectId,
                project_name: projectName,
                other_user: recipients[0]
            }
        });
    } catch (error) {
        console.error('Error starting conversation:', error);
        res.status(500).json({
            success: false,
            message: 'Error starting conversation',
            error: error.message
        });
    }
};

// Get decrypted messages for a conversation (participants ONLY)
exports.getMessages = async (req, res) => {
    try {
        const currentUserId = Number(req.user.userId);
        const { conversationId } = req.params;
        const { afterId, limit = 100 } = req.query;
        const parsedLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 100));

        const [convs] = await db.query(
            `SELECT c.*, p.name AS project_name
             FROM conversations c
             LEFT JOIN projects p ON c.project_id = p.id
             WHERE c.id = ?`,
            [conversationId]
        );

        if (convs.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Conversation not found'
            });
        }

        const conv = convs[0];
        if (!isParticipant(conv, currentUserId)) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden. You are not a participant in this private conversation.'
            });
        }

        const otherUserId = Number(conv.user1_id) === currentUserId ? conv.user2_id : conv.user1_id;
        const [otherUsers] = await db.query(
            'SELECT id, username, name, position, organization FROM users WHERE id = ?',
            [otherUserId]
        );

        let msgQuery = `
            SELECT m.*, p.name AS project_name
            FROM messages m
            LEFT JOIN projects p ON m.project_id = p.id
            WHERE m.conversation_id = ?
        `;
        const params = [conversationId];

        if (afterId && !Number.isNaN(Number(afterId))) {
            msgQuery += ' AND m.id > ?';
            params.push(Number(afterId));
        }

        msgQuery += ' ORDER BY m.id ASC LIMIT ?';
        params.push(parsedLimit);

        const [rows] = await db.query(msgQuery, params);

        // Mark incoming unread messages in this conversation as read
        await db.query(
            'UPDATE messages SET is_read = TRUE WHERE conversation_id = ? AND receiver_id = ? AND is_read = FALSE',
            [conversationId, currentUserId]
        );

        const messages = rows.map((row) => ({
            id: row.id,
            conversation_id: row.conversation_id,
            sender_id: row.sender_id,
            receiver_id: row.receiver_id,
            project_id: row.project_id,
            project_name: row.project_name,
            content: safeDecryptRow(row, conv),
            is_read: Boolean(row.is_read),
            created_at: row.created_at
        }));

        res.json({
            success: true,
            data: {
                conversation: {
                    id: conv.id,
                    project_id: conv.project_id,
                    project_name: conv.project_name,
                    other_user: otherUsers[0] || null
                },
                messages
            }
        });
    } catch (error) {
        console.error('Error fetching messages:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching messages',
            error: error.message
        });
    }
};

// Send an encrypted message in a private conversation (participants ONLY)
exports.sendMessage = async (req, res) => {
    try {
        const currentUserId = Number(req.user.userId);
        const { conversationId } = req.params;
        const { content, projectId = null } = req.body;

        if (!content || !String(content).trim()) {
            return res.status(400).json({
                success: false,
                message: 'Message content is required'
            });
        }

        const trimmedContent = String(content).trim();
        if (trimmedContent.length > 5000) {
            return res.status(400).json({
                success: false,
                message: 'Message cannot exceed 5000 characters'
            });
        }

        const [convs] = await db.query('SELECT * FROM conversations WHERE id = ?', [conversationId]);
        if (convs.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Conversation not found'
            });
        }

        const conv = convs[0];
        if (!isParticipant(conv, currentUserId)) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden. You are not a participant in this private conversation.'
            });
        }

        const receiverId = Number(conv.user1_id) === currentUserId
            ? Number(conv.user2_id)
            : Number(conv.user1_id);

        const parsedProjectId = projectId ? Number(projectId) : null;
        if (parsedProjectId) {
            const access = await canAccessProjectForChat(parsedProjectId, currentUserId);
            if (!access.ok) {
                return res.status(access.status).json({
                    success: false,
                    message: access.message
                });
            }
        }

        const encrypted = encryptMessage(trimmedContent, {
            conversationId: conv.id,
            user1Id: conv.user1_id,
            user2Id: conv.user2_id,
            senderId: currentUserId,
            receiverId
        });

        const [insertResult] = await db.query(
            `INSERT INTO messages (conversation_id, sender_id, receiver_id, project_id, encrypted_content, iv, auth_tag, key_version)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
            [
                conv.id,
                currentUserId,
                receiverId,
                parsedProjectId,
                encrypted.encrypted_content,
                encrypted.iv,
                encrypted.auth_tag
            ]
        );

        await db.query(
            'UPDATE conversations SET updated_at = CURRENT_TIMESTAMP, project_id = COALESCE(?, project_id) WHERE id = ?',
            [parsedProjectId, conv.id]
        );

        const [insertedRows] = await db.query(
            `SELECT m.id, m.conversation_id, m.sender_id, m.receiver_id, m.project_id, m.is_read, m.created_at, p.name AS project_name
             FROM messages m
             LEFT JOIN projects p ON m.project_id = p.id
             WHERE m.id = ?`,
            [insertResult.insertId]
        );

        const msgRow = insertedRows[0];
        res.status(201).json({
            success: true,
            data: {
                id: msgRow.id,
                conversation_id: msgRow.conversation_id,
                sender_id: msgRow.sender_id,
                receiver_id: msgRow.receiver_id,
                project_id: msgRow.project_id,
                project_name: msgRow.project_name,
                content: trimmedContent,
                is_read: Boolean(msgRow.is_read),
                created_at: msgRow.created_at
            }
        });
    } catch (error) {
        console.error('Error sending message:', error);
        res.status(500).json({
            success: false,
            message: 'Error sending message',
            error: error.message
        });
    }
};

// Mark all incoming messages in a conversation as read
exports.markConversationRead = async (req, res) => {
    try {
        const currentUserId = Number(req.user.userId);
        const { conversationId } = req.params;

        const [convs] = await db.query('SELECT id, user1_id, user2_id FROM conversations WHERE id = ?', [conversationId]);
        if (convs.length === 0) {
            return res.status(404).json({ success: false, message: 'Conversation not found' });
        }

        if (!isParticipant(convs[0], currentUserId)) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden. You are not a participant in this private conversation.'
            });
        }

        await db.query(
            'UPDATE messages SET is_read = TRUE WHERE conversation_id = ? AND receiver_id = ? AND is_read = FALSE',
            [conversationId, currentUserId]
        );

        res.json({ success: true, message: 'Conversation marked as read' });
    } catch (error) {
        console.error('Error marking conversation read:', error);
        res.status(500).json({
            success: false,
            message: 'Error marking conversation as read',
            error: error.message
        });
    }
};

// Get total unread messages count for the authenticated user
exports.getUnreadCount = async (req, res) => {
    try {
        const currentUserId = Number(req.user.userId);
        const [rows] = await db.query(
            'SELECT COUNT(*) AS unread_count FROM messages WHERE receiver_id = ? AND is_read = FALSE',
            [currentUserId]
        );
        res.json({
            success: true,
            unread_count: rows[0].unread_count
        });
    } catch (error) {
        console.error('Error fetching unread message count:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching unread message count',
            error: error.message
        });
    }
};

// Delete own message (sender ONLY)
exports.deleteMessage = async (req, res) => {
    try {
        const currentUserId = Number(req.user.userId);
        const { messageId } = req.params;

        const [rows] = await db.query('SELECT id, sender_id FROM messages WHERE id = ?', [messageId]);
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: 'Message not found' });
        }

        if (Number(rows[0].sender_id) !== currentUserId) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden. You can only delete your own messages.'
            });
        }

        await db.query('DELETE FROM messages WHERE id = ?', [messageId]);
        res.json({ success: true, message: 'Message deleted' });
    } catch (error) {
        console.error('Error deleting message:', error);
        res.status(500).json({
            success: false,
            message: 'Error deleting message',
            error: error.message
        });
    }
};

// Search users to start a new private conversation
exports.searchUsers = async (req, res) => {
    try {
        const currentUserId = Number(req.user.userId);
        const { q = '' } = req.query;
        const term = `%${String(q).trim()}%`;

        const [users] = await db.query(
            `SELECT id, username, name, position, organization
             FROM users
             WHERE id != ?
               AND (name LIKE ? OR username LIKE ? OR organization LIKE ?)
             ORDER BY name ASC
             LIMIT 20`,
            [currentUserId, term, term, term]
        );

        res.json({ success: true, data: users });
    } catch (error) {
        console.error('Error searching users:', error);
        res.status(500).json({
            success: false,
            message: 'Error searching users',
            error: error.message
        });
    }
};
