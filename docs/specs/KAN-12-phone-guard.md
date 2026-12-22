# KAN-12: Phone-call guard

## Goal

Create the single gateway that every future phone call must go through. The gateway takes a
hotel id, never a phone number, and can only route the call to the simulator. No calling code
exists yet; this task builds the guard before anything can dial.

This is task 8 in `docs/tasks.md`. Builds on KAN-5 (seeded hotels with fake phones) and
KAN-10 (`findHotelById`).

## Scope

### 1. Module `apps/api/src/lib/call-gateway.ts`

```ts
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
  target?: CallTarget; // defaults to simulatorTarget
  env?: NodeJS.ProcessEnv; // defaults to process.env
}

export function createCallGateway(deps: CallGatewayDeps): {
  placeCall(request: CallRequest): Promise<CallResult>;
};

/** Stub for the real simulator (later milestone). */
export const simulatorTarget: CallTarget;
```

- `placeCall(request: { hotelId; purpose })` keeps the agreed shape. It is returned by
  `createCallGateway` instead of exported bare, because the hotel lookup needs a database
  pool and the tests need to swap in a spy target. In the app, `server.ts` will build the
  gateway with `findHotel: (id) => findHotelById(pool, id)` when the first caller exists
  (not in this task; nothing calls it yet).
- **Strict** request object: a request with a `phone` (or any extra) key is rejected, so a
  number can never be smuggled in.
- `simulatorTarget` returns `{ status: 'simulated', hotelId }` and does nothing else.

### 2. `placeCall` steps (first failure wins, nothing after it runs)

| Step | Check                                    | Failure                                                  |
| ---- | ---------------------------------------- | -------------------------------------------------------- |
| 1    | `env.CALL_MODE === 'simulator'`          | `CallModeError`: `CALL_MODE must be "simulator" (got …)` |
| 2    | `CallRequestSchema.parse(request)`       | `CallRequestError` with the first zod issue              |
| 3    | `findHotel(hotelId)` returns a hotel     | `UnknownHotelError`: `Unknown hotel: <hotelId>`          |
| 4    | `target({ hotelId: hotel.id, purpose })` | target errors propagate unchanged                        |

- `CALL_MODE` is read on **every call**, not at module load, so it cannot be cached in a
  "good" state and tests can vary it. Missing, empty, `"Simulator"`, `"live"`, `"twilio"`
  etc. all throw. The error message shows the bad value (it is not a secret) or `(unset)`.
- The mode check comes first, so a bad mode does not even look up the hotel.
- The target argument is built field by field from the validated request, never by spreading
  the hotel, so the phone cannot leak in by accident.
- The three error classes extend `Error`, set `name`, and are exported so callers can tell
  them apart.

### 3. `.env.example`

```
# Where phone calls go. The only allowed value is "simulator"; anything else makes calls fail.
CALL_MODE=simulator
```

Pre-filled (unlike the other entries) because it is not a secret and the only valid value.

### 4. CLAUDE.md rule (Safety section)

> - Every phone call goes through `placeCall` in `apps/api/src/lib/call-gateway.ts`. Never
>   add code that dials a number directly, and never add a phone parameter to the gateway
>   or its target.

### 5. Docs

- `docs/tasks.md`: task 8 gets Jira key `KAN-12`; status Done when merged.
- `docs/decisions.md`: gateway built by a factory with injected lookup and target; strict
  request; `CALL_MODE` checked per call and before the lookup.
- `docs/architecture.md`: one line on the call gateway.

## Out of scope

The real simulator, voice, Twilio, the agent, an HTTP route for calls, wiring the gateway
into `server.ts`, logging or storing calls.

## Acceptance criteria

Unit tests in `apps/api/src/lib/call-gateway.test.ts`, no database. `findHotel` is a
`vi.fn()` returning a fixed test hotel (phone `+447700900123`); `target` is a `vi.fn()`
spy; `env` is passed in, `process.env` is never touched.

1. `CALL_MODE=simulator`, known hotel → resolves `{ status: 'simulated', hotelId }`; target
   called once. Also: `simulatorTarget` on its own returns the simulated result.
2. `CALL_MODE` missing, `''`, `'live'`, `'Simulator'` (`it.each`) → rejects with
   `CallModeError`; neither `findHotel` nor `target` called.
3. Unknown hotelId (`findHotel` returns `null`) → rejects with `UnknownHotelError` whose
   message contains the id; target not called. Non-UUID `hotelId`, empty `purpose`, and an
   extra `phone` key → `CallRequestError`; `findHotel` and target not called.
4. Target spy is called with exactly `{ hotelId, purpose }` (`toHaveBeenCalledWith`), and
   `JSON.stringify(spy.mock.calls)` does not contain the hotel's phone number.
5. `npm test`, `npm run lint`, `npm run typecheck` and `npm run format:check` pass.

## Resolved

- **Factory vs bare export:** `createCallGateway(deps)` returns `placeCall(request)`
  (recommended option, owner's choice).
- **Who writes what:** Claude implements this task (owner's choice).
- **Plan approval:** this spec was approved as the plan.
