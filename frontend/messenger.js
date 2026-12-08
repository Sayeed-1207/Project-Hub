const API_BASE_URL = `${window.location.origin}/api`;

const authManager = window.authManager || {
    getToken: () => localStorage.getItem('ProjectHub_token'),
    getUserData: () => {
        const data = localStorage.getItem('ProjectHub_user');
        return data ? JSON.parse(data) : null;
    },
    logout: () => {
        localStorage.removeItem('ProjectHub_token');
        localStorage.removeItem('ProjectHub_user');
        localStorage.removeItem('userId');
    },
    authenticatedFetch: async (url, options = {}) => {
        const token = authManager.getToken();
        const config = {
            ...options,
            headers: {
                'Content-Type': 'application/json',
                ...options.headers
            }
        };
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        const response = await fetch(url, config);
        if (response.status === 401) {
            authManager.logout();
            window.location.href = '/auth/login.html';
        }
        return response;
    }
};

// Elements
const currentUserInitials = document.getElementById('currentUserInitials');
const currentUserName = document.getElementById('currentUserName');
const conversationsList = document.getElementById('conversationsList');
const conversationsLoading = document.getElementById('conversationsLoading');
const conversationsEmpty = document.getElementById('conversationsEmpty');
const conversationSearch = document.getElementById('conversationSearch');

const chatPlaceholder = document.getElementById('chatPlaceholder');
const activeChat = document.getElementById('activeChat');
const recipientAvatar = document.getElementById('recipientAvatar');
const recipientName = document.getElementById('recipientName');
const recipientUsername = document.getElementById('recipientUsername');
const recipientSubtitle = document.getElementById('recipientSubtitle');
const viewRecipientProfile = document.getElementById('viewRecipientProfile');
const projectContextBanner = document.getElementById('projectContextBanner');
const contextProjectLink = document.getElementById('contextProjectLink');
const securityPeerName = document.getElementById('securityPeerName');
const messagesContainer = document.getElementById('messagesContainer');
const messagesLoading = document.getElementById('messagesLoading');
const messagesList = document.getElementById('messagesList');
const messageForm = document.getElementById('messageForm');
const messageInput = document.getElementById('messageInput');
const sendMessageBtn = document.getElementById('sendMessageBtn');

const newChatBtn = document.getElementById('newChatBtn');
const placeholderNewChatBtn = document.getElementById('placeholderNewChatBtn');
const newChatModal = document.getElementById('newChatModal');
const newChatOverlay = document.getElementById('newChatOverlay');
const closeNewChatModal = document.getElementById('closeNewChatModal');
const userSearchInput = document.getElementById('userSearchInput');
const userSearchResults = document.getElementById('userSearchResults');

// State
let currentUser = null;
let conversations = [];
let activeConversationId = null;
let activeProjectId = null;
let lastMessageId = 0;
let pollInterval = null;
let listPollInterval = null;

function getInitials(name) {
    if (!name) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text ?? '';
    return div.innerHTML;
}

function formatTime(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now - date;
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

async function initMessenger() {
    if (!authManager.getToken()) {
        window.location.href = '/auth/login.html';
        return;
    }

    currentUser = authManager.getUserData();
    if (!currentUser || !currentUser.userId) {
        window.location.href = '/auth/login.html';
        return;
    }

    currentUserInitials.textContent = getInitials(currentUser.name || currentUser.username);
    currentUserName.textContent = currentUser.name || currentUser.username;

    await loadConversations();

    // Check URL query params for deep-linked userId / projectId / conversationId
    const params = new URLSearchParams(window.location.search);
    const targetUserId = params.get('userId');
    const targetProjectId = params.get('projectId');
    const targetConvId = params.get('conversationId');

    if (targetUserId && Number(targetUserId) !== Number(currentUser.userId)) {
        await startConversationWith(Number(targetUserId), targetProjectId ? Number(targetProjectId) : null);
    } else if (targetConvId) {
        await openConversation(Number(targetConvId));
    }

    // Real-time incremental polling
    pollInterval = setInterval(() => {
        if (!document.hidden && activeConversationId) {
            pollNewMessages();
        }
    }, 3000);

    listPollInterval = setInterval(() => {
        if (!document.hidden) {
            loadConversations(true);
        }
    }, 6000);
}

async function loadConversations(silent = false) {
    if (!silent) {
        conversationsLoading.style.display = 'block';
        conversationsEmpty.style.display = 'none';
    }

    try {
        const response = await authManager.authenticatedFetch(`${API_BASE_URL}/messages/conversations`);
        const data = await response.json();

        if (response.ok && data.success) {
            conversations = data.data || [];
            renderConversationsList();
        }
    } catch (err) {
        console.error('Error loading conversations:', err);
    } finally {
        conversationsLoading.style.display = 'none';
    }
}

function renderConversationsList() {
    const query = conversationSearch.value.trim().toLowerCase();
    const filtered = conversations.filter((conv) => {
        if (!query) return true;
        const name = (conv.other_user?.name || '').toLowerCase();
        const username = (conv.other_user?.username || '').toLowerCase();
        const projectName = (conv.project_name || '').toLowerCase();
        return name.includes(query) || username.includes(query) || projectName.includes(query);
    });

    conversationsList.innerHTML = '';

    if (filtered.length === 0) {
        conversationsEmpty.style.display = 'block';
        return;
    }

    conversationsEmpty.style.display = 'none';

    filtered.forEach((conv) => {
        const item = document.createElement('div');
        item.className = `conversation-item ${Number(conv.id) === Number(activeConversationId) ? 'active' : ''}`;
        item.dataset.conversationId = conv.id;

        const other = conv.other_user || {};
        const lastMsg = conv.last_message;
        const previewText = lastMsg
            ? `${Number(lastMsg.sender_id) === Number(currentUser.userId) ? 'You: ' : ''}${lastMsg.content}`
            : 'No messages yet — say hello!';

        item.innerHTML = `
            <div class="conv-avatar">${escapeHtml(getInitials(other.name || other.username))}</div>
            <div class="conv-body">
                <div class="conv-top">
                    <span class="conv-name">${escapeHtml(other.name || 'User')}</span>
                    <span class="conv-time">${escapeHtml(formatTime(lastMsg?.created_at || conv.updated_at))}</span>
                </div>
                ${conv.project_name ? `<div class="conv-project-tag">💡 ${escapeHtml(conv.project_name)}</div>` : ''}
                <div class="conv-preview-row">
                    <span class="conv-preview">${escapeHtml(previewText)}</span>
                    ${conv.unread_count > 0 ? `<span class="conv-unread">${conv.unread_count}</span>` : ''}
                </div>
            </div>
        `;

        item.addEventListener('click', () => openConversation(conv.id));
        conversationsList.appendChild(item);
    });
}

async function startConversationWith(recipientId, projectId = null) {
    try {
        const response = await authManager.authenticatedFetch(`${API_BASE_URL}/messages/conversations`, {
            method: 'POST',
            body: JSON.stringify({ recipientId, projectId })
        });
        const data = await response.json();

        if (!response.ok || !data.success) {
            alert(data.message || 'Could not start conversation');
            return;
        }

        activeProjectId = projectId;
        await loadConversations(true);
        await openConversation(data.data.id);
    } catch (err) {
        console.error('Error starting conversation:', err);
        alert('Failed to start conversation.');
    }
}

async function openConversation(conversationId) {
    activeConversationId = conversationId;
    lastMessageId = 0;

    chatPlaceholder.style.display = 'none';
    activeChat.style.display = 'flex';
    messagesLoading.style.display = 'flex';
    messagesList.innerHTML = '';

    renderConversationsList();

    try {
        const response = await authManager.authenticatedFetch(`${API_BASE_URL}/messages/conversations/${conversationId}`);
        const data = await response.json();

        if (!response.ok || !data.success) {
            alert(data.message || 'Unable to open this private conversation');
            activeConversationId = null;
            activeChat.style.display = 'none';
            chatPlaceholder.style.display = 'flex';
            return;
        }

        const { conversation, messages } = data.data;
        const other = conversation.other_user || {};

        recipientAvatar.textContent = getInitials(other.name || other.username);
        recipientName.textContent = other.name || 'User';
        recipientUsername.textContent = `@${other.username || 'user'}`;
        securityPeerName.textContent = other.name || `@${other.username}`;

        const subtitleParts = [];
        if (other.position) subtitleParts.push(other.position);
        if (other.organization) subtitleParts.push(other.organization);
        recipientSubtitle.textContent = subtitleParts.join(' • ');

        viewRecipientProfile.href = `/view-profile.html?userId=${other.id}`;

        if (conversation.project_id && conversation.project_name) {
            projectContextBanner.style.display = 'block';
            contextProjectLink.textContent = conversation.project_name;
            contextProjectLink.href = `/project-view.html?id=${conversation.project_id}`;
            if (!activeProjectId) activeProjectId = conversation.project_id;
        } else {
            projectContextBanner.style.display = 'none';
        }

        renderMessages(messages, true);
        await loadConversations(true);
    } catch (err) {
        console.error('Error opening conversation:', err);
    } finally {
        messagesLoading.style.display = 'none';
    }
}

async function pollNewMessages() {
    if (!activeConversationId) return;
    try {
        const url = `${API_BASE_URL}/messages/conversations/${activeConversationId}${lastMessageId ? `?afterId=${lastMessageId}` : ''}`;
        const response = await authManager.authenticatedFetch(url);
        if (!response.ok) return;
        const data = await response.json();
        if (data.success && data.data.messages.length > 0) {
            renderMessages(data.data.messages, false);
            await loadConversations(true);
        }
    } catch (err) {
        console.error('Error polling messages:', err);
    }
}

function renderMessages(messages, reset) {
    if (reset) {
        messagesList.innerHTML = '';
    }

    if (messages.length === 0 && messagesList.children.length === 0) {
        messagesList.innerHTML = '<div class="no-messages-hint">🔒 This conversation is encrypted. Send a message below to discuss the project idea!</div>';
        return;
    }

    const hint = messagesList.querySelector('.no-messages-hint');
    if (hint && messages.length > 0) {
        hint.remove();
    }

    const wasNearBottom = messagesContainer.scrollHeight - messagesContainer.scrollTop - messagesContainer.clientHeight < 120;

    messages.forEach((msg) => {
        if (document.querySelector(`[data-message-id="${msg.id}"]`)) return;

        const isSent = Number(msg.sender_id) === Number(currentUser.userId);
        const row = document.createElement('div');
        row.className = `message-row ${isSent ? 'sent' : 'received'}`;
        row.dataset.messageId = msg.id;

        row.innerHTML = `
            ${msg.project_name ? `<div class="message-project-chip">💡 ${escapeHtml(msg.project_name)}</div>` : ''}
            <div class="message-bubble">${escapeHtml(msg.content)}</div>
            <div class="message-meta">
                <span>${escapeHtml(formatTime(msg.created_at))}</span>
                ${isSent ? `<span>${msg.is_read ? '✓✓ Read' : '✓ Sent'}</span>` : ''}
                ${isSent ? `<button type="button" class="delete-msg-btn" data-delete-id="${msg.id}">Delete</button>` : ''}
            </div>
        `;

        const delBtn = row.querySelector('.delete-msg-btn');
        if (delBtn) {
            delBtn.addEventListener('click', () => deleteMessage(msg.id, row));
        }

        messagesList.appendChild(row);
        if (Number(msg.id) > lastMessageId) {
            lastMessageId = Number(msg.id);
        }
    });

    if (reset || wasNearBottom) {
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
}

async function deleteMessage(messageId, rowEl) {
    try {
        const response = await authManager.authenticatedFetch(`${API_BASE_URL}/messages/${messageId}`, {
            method: 'DELETE'
        });
        const data = await response.json();
        if (response.ok && data.success) {
            rowEl.remove();
            loadConversations(true);
        } else {
            alert(data.message || 'Could not delete message');
        }
    } catch (err) {
        console.error('Error deleting message:', err);
    }
}

messageForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeConversationId) return;

    const content = messageInput.value.trim();
    if (!content) return;

    sendMessageBtn.disabled = true;

    try {
        const response = await authManager.authenticatedFetch(`${API_BASE_URL}/messages/conversations/${activeConversationId}`, {
            method: 'POST',
            body: JSON.stringify({
                content,
                projectId: activeProjectId
            })
        });
        const data = await response.json();

        if (response.ok && data.success) {
            messageInput.value = '';
            messageInput.style.height = 'auto';
            renderMessages([data.data], false);
            messagesContainer.scrollTop = messagesContainer.scrollHeight;
            await loadConversations(true);
        } else {
            alert(data.message || 'Failed to send message');
        }
    } catch (err) {
        console.error('Error sending message:', err);
        alert('Network error. Please try again.');
    } finally {
        sendMessageBtn.disabled = false;
        messageInput.focus();
    }
});

// Enter to send, Shift+Enter for newline
messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        messageForm.dispatchEvent(new Event('submit'));
    }
});

messageInput.addEventListener('input', () => {
    messageInput.style.height = 'auto';
    messageInput.style.height = Math.min(messageInput.scrollHeight, 140) + 'px';
});

conversationSearch.addEventListener('input', renderConversationsList);

// New Chat Modal
function openNewChatModal() {
    newChatModal.classList.add('show');
    userSearchInput.value = '';
    searchUsers('');
    setTimeout(() => userSearchInput.focus(), 50);
}

function closeNewChat() {
    newChatModal.classList.remove('show');
}

newChatBtn.addEventListener('click', openNewChatModal);
placeholderNewChatBtn.addEventListener('click', openNewChatModal);
closeNewChatModal.addEventListener('click', closeNewChat);
newChatOverlay.addEventListener('click', closeNewChat);

let searchTimer = null;
userSearchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => searchUsers(userSearchInput.value.trim()), 200);
});

async function searchUsers(query) {
    userSearchResults.innerHTML = '<p class="search-hint">Searching users...</p>';
    try {
        const response = await authManager.authenticatedFetch(`${API_BASE_URL}/messages/users?q=${encodeURIComponent(query)}`);
        const data = await response.json();

        if (!response.ok || !data.success) {
            userSearchResults.innerHTML = '<p class="search-hint">Could not load users.</p>';
            return;
        }

        const users = data.data || [];
        if (users.length === 0) {
            userSearchResults.innerHTML = '<p class="search-hint">No matching users found.</p>';
            return;
        }

        userSearchResults.innerHTML = '';
        users.forEach((u) => {
            const row = document.createElement('div');
            row.className = 'user-result-item';
            row.innerHTML = `
                <div class="user-result-left">
                    <div class="conv-avatar">${escapeHtml(getInitials(u.name || u.username))}</div>
                    <div class="user-result-info">
                        <strong>${escapeHtml(u.name)}</strong>
                        <span>@${escapeHtml(u.username)}${u.organization ? ` • ${escapeHtml(u.organization)}` : ''}</span>
                    </div>
                </div>
                <span class="btn btn-primary btn-sm">Message</span>
            `;
            row.addEventListener('click', async () => {
                closeNewChat();
                await startConversationWith(u.id, null);
            });
            userSearchResults.appendChild(row);
        });
    } catch (err) {
        console.error('Error searching users:', err);
        userSearchResults.innerHTML = '<p class="search-hint">Error searching users.</p>';
    }
}

initMessenger();
