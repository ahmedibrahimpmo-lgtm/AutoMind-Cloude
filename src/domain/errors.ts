/**
 * src/domain/errors.ts
 *
 * REQ-CLOUD-030: Typed HTTP errors. errorHandler.ts already reads
 * `statusCode`, so throwing any of these produces the correct response
 * with no extra plumbing.
 */

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class BadRequestError extends HttpError {
  constructor(message = 'Bad request.') {
    super(400, message);
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = 'Unauthorized.') {
    super(401, message);
  }
}

export class ForbiddenError extends HttpError {
  constructor(message = 'Forbidden.') {
    super(403, message);
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Not found.') {
    super(404, message);
  }
}

export class ConflictError extends HttpError {
  constructor(message = 'Conflict.') {
    super(409, message);
  }
}

export class ServiceUnavailableError extends HttpError {
  constructor(message = 'Service unavailable.') {
    super(503, message);
  }
}
