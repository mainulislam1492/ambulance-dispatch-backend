import { Role } from "@prisma/client";

declare global {
  namespace Express {
    interface Request {
      user?: { userId: string; email: string; name: string; role: Role };
    }
  }
}

export {};
