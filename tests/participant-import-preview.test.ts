import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { participantImportPreviewRows } from "../worker/domain/participants/import-preview";
import { createXlsx } from "../worker/export/xlsx";

describe("preview upload peserta", () => {
  it("tetap membaca template web dengan tempat dan tanggal lahir terpisah", () => {
    const workbook = XLSX.read(createXlsx([{
      name: "Data Peserta",
      rows: [
        ["No", "Nama Lengkap", "NIK", "Tempat Lahir", "Tanggal Lahir", "Alamat"],
        [1, "Peserta Contoh", "0123456789012345", "Medan", "2001-11-24", "Alamat contoh"],
      ],
      textColumns: [2],
      dateColumns: [4],
    }]), { type: "array", cellDates: false });
    const sheet = workbook.Sheets["Data Peserta"]!;
    const rows = participantImportPreviewRows(sheet, new Map());
    expect(rows).toEqual([{
      row: 2,
      name: "PESERTA CONTOH",
      nik: "0123456789012345",
      birthPlace: "Medan",
      birthDate: "2001-11-24",
      address: "Alamat contoh",
      action: "CREATE",
      errors: [],
    }]);
  });

  it("membaca kolom SIDIA dan memisahkan tempat serta tanggal lahir", () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      [],
      ["No", "Nama", "Nomor KTP / NIK", "Tempat, Tanggal Lahir", "Alamat Lengkap"],
      [1, "Peserta Contoh", "0123456789012345", "Medan, 2 Februari 2001", "Alamat contoh"],
      [2, "Peserta Kedua", "1234567890123456", "Binjai, 9 Nopember 1999", "Alamat kedua"],
    ]);
    const rows = participantImportPreviewRows(sheet, new Map([["0123456789012345", "existing-id"]]));
    expect(rows.map((row) => row.name)).toEqual(["PESERTA CONTOH", "PESERTA KEDUA"]);
    expect(rows.map(({ row, nik, birthPlace, birthDate, action, errors }) => ({
      row, nik, birthPlace, birthDate, action, errors,
    }))).toEqual([
      { row: 3, nik: "0123456789012345", birthPlace: "Medan", birthDate: "2001-02-02", action: "UPDATE", errors: [] },
      { row: 4, nik: "1234567890123456", birthPlace: "Binjai", birthDate: "1999-11-09", action: "CREATE", errors: [] },
    ]);
  });

  it("menandai tempat dan tanggal SIDIA yang tidak dapat dipisah atau dibaca", () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ["No", "Nama", "Nomor KTP / NIK", "Tempat, Tanggal Lahir", "Alamat Lengkap"],
      [1, "Peserta A", "0123456789012345", "Medan 2 Februari 2001", ""],
      [2, "Peserta B", "1234567890123456", "Medan, 31 Februari 2001", ""],
      [3, "Peserta C", "2345678901234567", "", ""],
    ]);
    const rows = participantImportPreviewRows(sheet, new Map());
    expect(rows[0]?.errors).toContain("Tempat dan tanggal lahir tidak valid; pisahkan dengan satu koma");
    expect(rows[1]?.errors).toContain("Tanggal lahir tidak valid");
    expect(rows[1]?.birthDate).toBe("");
    expect(rows[2]?.errors).toContain("Tempat dan tanggal lahir tidak valid; pisahkan dengan satu koma");
  });
});
