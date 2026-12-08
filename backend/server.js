const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');
const os = require('os');
const fs = require('fs');

// Load environment variables from project root regardless of cwd
dotenv.config({ path: path.join(__dirname, '../.env') });

const db = require('./config/db');
const { securityHeaders, requestLogger } = require('./middleware/security');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 5500; // Dedicated port for ProjectHub

app.disable('x-powered-by');

// Middleware
app.use(securityHeaders);
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(requestLogger);

// Routes
const authRoutes = require('./routes/authRoutes');
const profileRoutes = require('./routes/profileRoutes');
const projectRoutes = require('./routes/projectRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const messageRoutes = require('./routes/messageRoutes');

app.use('/api', authRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/messages', messageRoutes);

// Never cache the app entry so desktop/PWA launches always use the latest public design
app.get('/app-entry.html', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(path.join(__dirname, '../frontend/app-entry.html'));
});

// Serve static files from frontend directory
app.use(express.static(path.join(__dirname, '../frontend')));

// Serve static files from Auth directory (case-exact for Linux/macOS/Vercel)
app.use('/auth', express.static(path.join(__dirname, '../Auth')));

// Health check with DB verification
app.get('/api/health', async (req, res) => {
    let dbStatus = 'connected';
    try {
        await db.query('SELECT 1');
    } catch (err) {
        dbStatus = 'disconnected';
    }
    res.status(dbStatus === 'connected' ? 200 : 503).json({
        status: dbStatus === 'connected' ? 'OK' : 'DEGRADED',
        message: 'Server is running',
        database: dbStatus,
        uptimeSeconds: Math.floor(process.uptime())
    });
});

// Deployment-safe database configuration diagnostics (never exposes passwords)
app.get('/api/config-status', async (req, res) => {
    let database = 'disconnected';
    try {
        await db.query('SELECT 1');
        database = 'connected';
    } catch (error) {
        database = 'disconnected';
    }

    res.status(database === 'connected' ? 200 : 503).json({
        success: database === 'connected',
        database,
        databaseUrlConfigured: Boolean(process.env.MYSQL_URL || process.env.DATABASE_URL),
        databaseVariablesConfigured: Boolean(
            process.env.DB_HOST || process.env.MYSQLHOST
        ),
        environment: process.env.NODE_ENV || 'development'
    });
});

// Return the local network address for sharing the app over the same Wi-Fi/LAN
app.get('/api/share-info', (req, res) => {
    const interfaces = os.networkInterfaces();
    const addresses = [];

    for (const entries of Object.values(interfaces)) {
        for (const entry of entries || []) {
            if (entry.family === 'IPv4' && !entry.internal) {
                addresses.push(entry.address);
            }
        }
    }

    res.json({
        success: true,
        data: {
            urls: [...new Set(addresses)].map(address => `http://${address}:${PORT}`)
        }
    });
});

// 404 & centralized error handling middleware
app.use(notFoundHandler);
app.use(errorHandler);

async function initializeDatabaseSchema() {
    if (process.env.NODE_ENV !== 'production') return;

    const schemaPath = path.join(__dirname, '../database/schema.sql');
    let schema;
    try {
        schema = fs.readFileSync(schemaPath, 'utf8');
    } catch (error) {
        console.error('[STARTUP] Could not read database schema:', error.message);
        return;
    }

    const statements = schema
        .split(/;\s*(?:\r?\n|$)/)
        .map(statement => statement.trim())
        .filter(statement =>
            statement &&
            !/^CREATE DATABASE\b/i.test(statement) &&
            !/^USE\s+/i.test(statement)
        );

    for (const statement of statements) {
        try {
            await db.query(statement);
        } catch (error) {
            if (!['ER_TABLE_EXISTS_ERROR', 'ER_DUP_KEYNAME'].includes(error.code)) {
                console.error('[STARTUP] Database initialization failed:', error.message);
                return;
            }
        }
    }

    console.log('[STARTUP] Database schema initialized');
}

if (require.main === module) {
    initializeDatabaseSchema().finally(() => {
        app.listen(PORT, '0.0.0.0', () => {
            console.log(`ProjectHub is running at http://localhost:${PORT}`);
            console.log(`Health check: http://localhost:${PORT}/api/health`);
        });
    });
}

module.exports = app;
