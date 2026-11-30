import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import { useIdempotencyKey } from "./idempotency";
import { reportIncident } from "./incidents";
import { ReportIncidentView } from "@/components/report-incident-view";

// Mocked outright: the real module pulls in api.ts -> crypto.ts ->
// @noble/curves (ESM jest does not transform). Only the call matters here.
jest.mock("./incidents", () => ({ reportIncident: jest.fn() }));
jest.mock("./api", () => ({ ApiError: class ApiError extends Error {} }));
const mockReportIncident = reportIncident as jest.MockedFunction<typeof reportIncident>;

describe("useIdempotencyKey", () => {
  it("returns the same key on every retry until done(), then a new one", async () => {
    const { result } = await renderHook(() => useIdempotencyKey());
    const first = result.current.current();
    expect(result.current.current()).toBe(first);
    expect(result.current.current()).toBe(first);

    result.current.done();
    const second = result.current.current();
    expect(second).not.toBe(first);
    expect(second).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("survives a re-render: the key belongs to the action, not to one render", async () => {
    const { result, rerender } = await renderHook(() => useIdempotencyKey());
    const first = result.current.current();
    await rerender({});
    expect(result.current.current()).toBe(first);
  });
});

describe("a retried incident report reuses its key (fleetly#10)", () => {
  beforeEach(() => mockReportIncident.mockReset());

  it("sends the same idempotency key after a failed attempt", async () => {
    // First attempt: the response is lost (network error after the
    // server may already have committed). Second attempt succeeds.
    mockReportIncident
      .mockRejectedValueOnce(new Error("Network request failed"))
      .mockResolvedValueOnce({ id: "incident-1" });
    const onDone = jest.fn();

    await render(<ReportIncidentView tripId="t1" vehicleId="v1" onDone={onDone} onCancel={jest.fn()} />);
    await fireEvent.changeText(screen.getByPlaceholderText("What's happening?"), "Flat tyre");

    await act(async () => {
      await fireEvent.press(screen.getByText("Send to dispatcher"));
    });
    expect(onDone).not.toHaveBeenCalled();

    await act(async () => {
      await fireEvent.press(screen.getByText("Send to dispatcher"));
    });
    expect(onDone).toHaveBeenCalledTimes(1);

    const keys = mockReportIncident.mock.calls.map(([input]) => input.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });
});
