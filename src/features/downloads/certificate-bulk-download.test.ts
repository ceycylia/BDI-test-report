import { beforeEach, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
import { adminDownload, adminMutation } from "../admin-auth/admin-api";
import { prepareCertificateArchive } from "./certificate-bulk-download";

vi.mock("../admin-auth/admin-api", () => ({
  adminDownload: vi.fn(),
  adminMutation: vi.fn(),
}));

beforeEach(() => vi.resetAllMocks());

it("keeps print downloads grouped into fronts and one back page", async () => {
  const format = "print";
  const participantIds = Array.from({ length: 6 }, (_, i) => `p${i}`);
  vi.mocked(adminMutation).mockResolvedValue({ participantIds });
  vi.mocked(adminDownload).mockImplementation(async (path, init) => {
    expect(path).toContain(`?format=${format}`);
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ trainingId: "t1", cohortId: "c1" });
    const pdf = await PDFDocument.create();
    const count = path.includes("download-fronts") ? body.participantIds.length : 1;
    for (let i = 0; i < count; i++) pdf.addPage([842, 595]);
    return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
  });

  const archive = await prepareCertificateArchive("t1", "c1", format);
  expect(adminDownload).toHaveBeenCalledTimes(3);
  const bodies = vi.mocked(adminDownload).mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
  expect(bodies[0].participantIds).toEqual(participantIds.slice(0, 5));
  expect(bodies[1].participantIds).toEqual(participantIds.slice(5));
  expect(bodies[2].participantId).toBe("p0");
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  expect((await PDFDocument.load(files["Sertifikat Depan.pdf"]!)).getPageCount()).toBe(6);
  expect((await PDFDocument.load(files["Sertifikat Belakang.pdf"]!)).getPageCount()).toBe(1);
});

it("downloads a two-page digital PDF named for each participant without overwriting duplicate names", async () => {
  const participants = [
    { id: "p1", name: "Cecylia Dear", certificateId: "c1" },
    { id: "p2", name: "Syahli Kurniawan", certificateId: "c2" },
    { id: "p3", name: "Cecylia Dear", certificateId: "c3" },
  ];
  vi.mocked(adminMutation).mockResolvedValue({
    participantIds: participants.map((p) => p.id), participants,
  });
  vi.mocked(adminDownload).mockImplementation(async (path) => {
    const index = participants.findIndex((p) => path === `/api/admin/participants/certificates/${p.certificateId}/download?format=digital`);
    expect(index).toBeGreaterThanOrEqual(0);
    const pdf = await PDFDocument.create();
    pdf.addPage([842 + index, 595]);
    pdf.addPage([842, 594 - index]);
    return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
  });

  const archive = await prepareCertificateArchive("t1", "c1", "digital");
  expect(adminDownload).toHaveBeenCalledTimes(3);
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  const names = ["Cecylia Dear.pdf", "Syahli Kurniawan.pdf", "Cecylia Dear (2).pdf"];
  expect(Object.keys(files)).toEqual(names);
  for (const [index, name] of names.entries()) {
    const pdf = await PDFDocument.load(files[name]!);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 842 + index, height: 595 });
    expect(pdf.getPage(1).getSize()).toEqual({ width: 842, height: 594 - index });
  }
});
