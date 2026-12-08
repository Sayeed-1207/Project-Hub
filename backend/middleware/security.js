/**
 * Sets baseline HTTP security headers across all responses.
 */
function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
}

/**
 * Logs concise API request timing without noisy static asset logs.
 */
function requestLogger(req, res, next) {
    if (!req.path.startsWith('/api')) {
        return next();
    }
    const start = Date.now();
    res.on('finish', () => {
        const ms = Date.now() - start;
        console.log(`[API] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
    });
    next();
}

/**
 * Simple sliding-window in-memory rate limiter for sensitive auth endpoints.
 */
function createRateLimiter({ windowMs = 60 * 1000, max = 30 } = {}) {
    const hits = new Map();

    // Periodically prune expired entries to avoid unbounded memory growth
    const cleanup = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits.entries()) {
            if (now > entry.resetAt) hits.delete(key);
        }
    }, windowMs);
    if (cleanup.unref) cleanup.unref();

    return (req, res, next) => {
        const key = `${req.ip || 'local'}:${req.path}`;
        const now = Date.now();
        const entry = hits.get(key);

        if (!entry || now > entry.resetAt) {
            hits.set(key, { count: 1, resetAt: now + windowMs });
            return next();
        }

        entry.count += 1;
        if (entry.count > max) {
            return res.status(429).json({
                success: false,
                message: 'Too many requests. Please try again in a minute.'
            });
        }
        next();
    };
}

module.exports = {
    securityHeaders,
    requestLogger,
    createRateLimiter
};
