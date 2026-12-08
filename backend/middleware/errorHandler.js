const { AppError } = require('../utils/response');

function notFoundHandler(req, res, next) {
    if (req.path.startsWith('/api')) {
        return next(new AppError(`API route not found: ${req.method} ${req.originalUrl}`, 404));
    }
    next();
}

function errorHandler(err, req, res, next) {
    let statusCode = err.statusCode || 500;
    let message = err.message || 'Internal server error';

    // Map common database & JWT errors cleanly
    if (err.code === 'ER_DUP_ENTRY') {
        statusCode = 409;
        message = 'Duplicate entry. Resource already exists.';
    } else if (err.code === 'ER_NO_REFERENCED_ROW_2') {
        statusCode = 400;
        message = 'Referenced record does not exist.';
    } else if (err.name === 'JsonWebTokenError') {
        statusCode = 401;
        message = 'Invalid authentication token.';
    } else if (err.name === 'TokenExpiredError') {
        statusCode = 401;
        message = 'Authentication token expired.';
    }

    if (statusCode >= 500) {
        console.error('[ERROR]', err.stack || err);
    }

    res.status(statusCode).json({
        success: false,
        message,
        ...(process.env.NODE_ENV === 'development' && statusCode >= 500 ? { error: err.message } : {})
    });
}

module.exports = {
    notFoundHandler,
    errorHandler
};
