/** A refusal that reaches the client as an HTTP status and a body of the form {"error": {"code", "message"}}. */
export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
