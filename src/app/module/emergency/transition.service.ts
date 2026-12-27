import { EmergencyStatus, Prisma } from "@prisma/client";
import { ApiError } from "../../utils/ApiError";
import { assertTransition } from "../../utils/statusMachine";

export interface TransitionParams {
  requestId: string;
  from: EmergencyStatus;
  to: EmergencyStatus;
  actorId?: string | null;
  reason?: string | null;
  /** Extra columns to set in the same UPDATE (completedAt, cancelReason, fee...). */
  data?: Prisma.EmergencyRequestUpdateManyMutationInput;
}

/**
 * The ONLY place an emergency request changes status.
 *  1. rejects any transition not in the state machine (409)
 *  2. applies it as a conditional UPDATE (… WHERE status = :from) so two concurrent writers cannot both win
 *  3. appends a status_history row in the same transaction
 */
export async function transitionStatus(tx: Prisma.TransactionClient, p: TransitionParams): Promise<void> {
  assertTransition(p.from, p.to);
  const res = await tx.emergencyRequest.updateMany({
    where: { id: p.requestId, status: p.from },
    data: { ...p.data, status: p.to },
  });
  if (res.count === 0) throw new ApiError(409, "Request was changed by another operation", [], "REQUEST_HANDLED");
  await tx.statusHistory.create({
    data: { requestId: p.requestId, fromStatus: p.from, toStatus: p.to, changedById: p.actorId ?? null, reason: p.reason ?? null },
  });
}
