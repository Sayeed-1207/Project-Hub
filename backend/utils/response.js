class AppError extends Error {
    constructor(message, statusCode = 500, details = undefined) {
        super(message);
        this.statusCode = statusCode;
        this.details = details;
        this.isOperational = true;
        Error.captureStackTrace(this, this.constructor);
    }
}

const asyncHandler = (fn) => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
};

function sendSuccess(res, { statusCode = 200, message = undefined, data = undefined, ...extra } = {}) {
    const payload = { success: true };
    if (message !== undefined) payload.message = message;
    if (data !== undefined) payload.data = data;
    Object.assign(payload, extra);
    return res.status(statusCode).json(payload);
}

module.exports = {
    AppError,
    asyncHandler,
    sendSuccess
};
