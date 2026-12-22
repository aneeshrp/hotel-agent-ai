import type { Hotel } from '@hotel-agent/mcp-hotel';
import { z } from 'zod';

/**
 * The single gateway for phone calls. It takes a hotel id, never a phone number, and only
 * routes to the simulator. Never add code that dials a number directly.
 */

export const CallRequestSchema = z.strictObject({
  hotelId: z.uuid(),
  purpose: z.string().trim().min(1).max(500),
});
export type CallRequest = z.infer<typeof CallRequestSchema>;

/** What the call target receives. Deliberately has no phone field. */
export interface CallTargetRequest {
  hotelId: string;
  purpose: string;
}

export interface CallResult {
  status: 'simulated';
  hotelId: string;
}

export type CallTarget = (request: CallTargetRequest) => Promise<CallResult>;

export interface CallGatewayDeps {
  findHotel: (id: string) => Promise<Hotel | null>;
  target?: CallTarget;
  env?: NodeJS.ProcessEnv;
}

export class CallModeError extends Error {
  override name = 'CallModeError';
}

export class CallRequestError extends Error {
  override name = 'CallRequestError';
}

export class UnknownHotelError extends Error {
  override name = 'UnknownHotelError';
}

/** Stub for the real simulator (later milestone). */
export const simulatorTarget: CallTarget = (request) =>
  Promise.resolve({ status: 'simulated', hotelId: request.hotelId });

export function createCallGateway(deps: CallGatewayDeps): {
  placeCall(request: CallRequest): Promise<CallResult>;
} {
  const target = deps.target ?? simulatorTarget;

  async function placeCall(request: CallRequest): Promise<CallResult> {
    // Read on every call so the mode can never be cached in a "good" state.
    const mode = (deps.env ?? process.env).CALL_MODE;
    if (mode !== 'simulator') {
      const got = mode === undefined || mode === '' ? '(unset)' : JSON.stringify(mode);
      throw new CallModeError(`CALL_MODE must be "simulator" (got ${got})`);
    }

    const parsed = CallRequestSchema.safeParse(request);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join('.') ?? '';
      throw new CallRequestError(`Invalid call request: ${path}: ${issue?.message ?? ''}`);
    }
    const { hotelId, purpose } = parsed.data;

    const hotel = await deps.findHotel(hotelId);
    if (hotel === null) {
      throw new UnknownHotelError(`Unknown hotel: ${hotelId}`);
    }

    // Built field by field: the hotel (and its phone) is never spread into the target call.
    return target({ hotelId: hotel.id, purpose });
  }

  return { placeCall };
}
