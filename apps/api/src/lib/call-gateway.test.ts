import type { Hotel } from '@hotel-agent/mcp-hotel';
import { describe, expect, it, vi } from 'vitest';
import {
  CallModeError,
  CallRequestError,
  UnknownHotelError,
  createCallGateway,
  simulatorTarget,
  type CallRequest,
  type CallTarget,
} from './call-gateway.js';

const hotel: Hotel = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Test Hotel',
  city: 'City X',
  pricePerNight: 10000,
  rating: 4.2,
  maxGuests: 2,
  totalRooms: 10,
  phone: '+447700900123',
  latitude: 51.5,
  longitude: -0.12,
};

const request: CallRequest = { hotelId: hotel.id, purpose: 'Ask for a rate for 2 nights' };

function setup(env: NodeJS.ProcessEnv = { CALL_MODE: 'simulator' }) {
  const findHotel = vi.fn((id: string) => Promise.resolve(id === hotel.id ? hotel : null));
  const target = vi.fn<CallTarget>(simulatorTarget);
  const { placeCall } = createCallGateway({ findHotel, target, env });
  return { findHotel, target, placeCall };
}

describe('placeCall', () => {
  it('returns a simulated result when CALL_MODE is simulator', async () => {
    const { target, placeCall } = setup();
    await expect(placeCall(request)).resolves.toEqual({
      status: 'simulated',
      hotelId: hotel.id,
    });
    expect(target).toHaveBeenCalledTimes(1);
  });

  it('uses the simulator stub by default', async () => {
    const { placeCall } = createCallGateway({
      findHotel: () => Promise.resolve(hotel),
      env: { CALL_MODE: 'simulator' },
    });
    await expect(placeCall(request)).resolves.toEqual({
      status: 'simulated',
      hotelId: hotel.id,
    });
  });

  it.each([
    ['missing', {}],
    ['empty', { CALL_MODE: '' }],
    ['live', { CALL_MODE: 'live' }],
    ['wrong case', { CALL_MODE: 'Simulator' }],
  ])('throws and calls nothing when CALL_MODE is %s', async (_label, env) => {
    const { findHotel, target, placeCall } = setup(env);
    await expect(placeCall(request)).rejects.toThrow(CallModeError);
    expect(findHotel).not.toHaveBeenCalled();
    expect(target).not.toHaveBeenCalled();
  });

  it('throws a clear error for an unknown hotel', async () => {
    const { target, placeCall } = setup();
    const unknownId = '22222222-2222-4222-8222-222222222222';
    const result = placeCall({ hotelId: unknownId, purpose: 'x' });
    await expect(result).rejects.toThrow(UnknownHotelError);
    await expect(result).rejects.toThrow(unknownId);
    expect(target).not.toHaveBeenCalled();
  });

  it.each([
    ['non-UUID hotelId', { hotelId: 'not-a-uuid', purpose: 'x' }],
    ['empty purpose', { hotelId: hotel.id, purpose: '  ' }],
    ['extra phone key', { hotelId: hotel.id, purpose: 'x', phone: '+447700900999' }],
  ])('rejects a request with %s', async (_label, bad) => {
    const { findHotel, target, placeCall } = setup();
    await expect(placeCall(bad as CallRequest)).rejects.toThrow(CallRequestError);
    expect(findHotel).not.toHaveBeenCalled();
    expect(target).not.toHaveBeenCalled();
  });

  it("never passes the hotel's phone number to the call target", async () => {
    const { target, placeCall } = setup();
    await placeCall(request);
    expect(target).toHaveBeenCalledWith({ hotelId: hotel.id, purpose: request.purpose });
    expect(JSON.stringify(target.mock.calls)).not.toContain(hotel.phone);
  });
});

describe('simulatorTarget', () => {
  it('returns a simulated result', async () => {
    await expect(simulatorTarget({ hotelId: hotel.id, purpose: 'x' })).resolves.toEqual({
      status: 'simulated',
      hotelId: hotel.id,
    });
  });
});
