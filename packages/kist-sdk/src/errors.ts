export interface KistApiErrorOptions {
  status: number;
  code: string;
  details?: unknown;
  retryAfter?: number;
}

export class KistApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly retryAfter?: number;

  constructor(message: string, options: KistApiErrorOptions) {
    super(message);
    this.name = 'KistApiError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.retryAfter = options.retryAfter;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
