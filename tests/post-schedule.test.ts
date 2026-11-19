import { describe, expect, it } from "vitest";
import { postStartsBeforePre } from "../worker/domain/scheduling/post-schedule";

describe("urutan jadwal Post-Test", () => {
  const pre = { status: "SCHEDULED" as const, startAt: "2026-11-26T00:00:00.000Z" };

  it("menerima waktu buka yang sama atau sesudah Pre-Test", () => {
    expect(postStartsBeforePre(pre, { status: "SCHEDULED", startAt: pre.startAt })).toBe(false);
    expect(postStartsBeforePre(pre, { status: "SCHEDULED", startAt: "2026-11-27T00:00:00.000Z" })).toBe(false);
  });

  it("menolak tanggal lebih awal dan jam lebih awal pada hari yang sama", () => {
    expect(postStartsBeforePre(pre, { status: "SCHEDULED", startAt: "2026-11-25T00:00:00.000Z" })).toBe(true);
    expect(postStartsBeforePre(pre, { status: "SCHEDULED", startAt: "2026-11-25T23:59:00.000Z" })).toBe(true);
  });

  it("menolak Buka Sekarang jika Pre-Test baru terjadwal di masa depan", () => {
    expect(postStartsBeforePre(pre, { status: "OPEN_NOW" }, Date.parse("2026-11-25T00:00:00.000Z"))).toBe(true);
  });

  it("menolak jadwal Post-Test yang sudah lewat ketika Pre-Test dibuka sekarang", () => {
    expect(postStartsBeforePre(
      { status: "OPEN_NOW" },
      { status: "SCHEDULED", startAt: "2026-11-25T00:00:00.000Z" },
      Date.parse("2026-11-26T00:00:00.000Z"),
    )).toBe(true);
    expect(postStartsBeforePre(
      { status: "OPEN_NOW" },
      { status: "SCHEDULED", startAt: "2026-11-26T00:00:00.000Z" },
      Date.parse("2026-11-26T00:00:30.000Z"),
    )).toBe(false);
  });
});
