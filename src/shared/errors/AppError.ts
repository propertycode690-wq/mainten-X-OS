export class AppError extends Error {
  public statusCode: number;
  public code: string;
  public details?: any;

  constructor(message: string, statusCode = 400, code = "APP_ERROR", details?: any) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class NotFoundError extends AppError {
  constructor(resource = "Resource", message?: string) {
    super(message || `${resource} not found`, 404, "NOT_FOUND");
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized access", code = "UNAUTHORIZED", details?: any) {
    super(message, 401, code, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden: Insufficient permissions") {
    super(message, 403, "FORBIDDEN");
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict: Record already exists", details?: any) {
    super(message, 409, "CONFLICT", details);
  }
}

export class ValidationError extends AppError {
  constructor(message = "Validation failed", details?: any) {
    super(message, 400, "VALIDATION_ERROR", details);
  }
}

export class BusinessRuleError extends AppError {
  constructor(message: string, details?: any) {
    super(message, 422, "BUSINESS_RULE_VIOLATION", details);
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Bad request", details?: any) {
    super(message, 400, "BAD_REQUEST", details);
  }
}

export class InsufficientInventoryError extends AppError {
  public availableQuantity: number;
  public requestedQuantity: number;
  public uom: string;

  constructor(
    message: string,
    availableQuantity: number,
    requestedQuantity: number,
    uom: string
  ) {
    super(message, 400, "INSUFFICIENT_INVENTORY", {
      availableQuantity,
      requestedQuantity,
      uom,
    });
    this.name = "InsufficientInventoryError";
    this.availableQuantity = availableQuantity;
    this.requestedQuantity = requestedQuantity;
    this.uom = uom;
  }
}

