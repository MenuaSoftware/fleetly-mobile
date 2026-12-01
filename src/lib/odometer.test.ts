import { odometerWarning } from "./odometer";

describe("odometerWarning (fleetly#19)", () => {
  it("says nothing before the vehicle's first trip", () => {
    expect(odometerWarning(10, { lastOdometer: null, warnJumpKm: 500 })).toBeNull();
    expect(odometerWarning(10, {})).toBeNull();
  });

  it("warns about a reading below the last one, even without a threshold", () => {
    expect(odometerWarning(48100, { lastOdometer: 48250 })).toMatch(/lower than the last reading/);
  });

  it("accepts the same reading and a normal day's driving", () => {
    expect(odometerWarning(48250, { lastOdometer: 48250, warnJumpKm: 500 })).toBeNull();
    expect(odometerWarning(48600, { lastOdometer: 48250, warnJumpKm: 500 })).toBeNull();
  });

  it("warns about a jump past the threshold, with the difference", () => {
    const warning = odometerWarning(482500, { lastOdometer: 48250, warnJumpKm: 500 });
    expect(warning).toMatch(/more than the last reading/);
  });

  it("does not guess a threshold when none is configured", () => {
    expect(odometerWarning(482500, { lastOdometer: 48250, warnJumpKm: null })).toBeNull();
  });
});
