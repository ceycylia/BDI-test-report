export type CertificateOfficial = {
  name: string;
  title: string;
  nip: string;
  place: string;
  signature: string | null;
};
export type WorkspaceSettings = {
  requiredMaterialIds: string[];
  cohortDates: { start: string; end: string };
  numbering: { certificateStart: string; letterStart: string };
  front: {
    declaration: string;
    narrative: string;
    dateRule?: "COHORT_MINUS_TWO";
    separatePrint?: boolean;
    printNarrative?: string;
    issueDate: string;
  };
  training: {
    digitalSigner: "bdi" | "pusdiklat";
    printSigner: "bdi" | "pusdiklat";
    certificateFormat: string;
    letterFormat: string;
  };
  officials: { bdi: CertificateOfficial; pusdiklat: CertificateOfficial };
  materials: Array<{ id: string; name: string; jp: number; english: string }>;
};
export function dateLabel(value: string) {
  return value
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(value + "T00:00:00Z"))
    : "";
}

export function dateRangeLabel(start: string, end: string) {
  if (start === end) return dateLabel(start);
  const first = dateLabel(start),
    last = dateLabel(end);
  if (start.slice(0, 7) === end.slice(0, 7))
    return `${Number(start.slice(8))} s.d. ${last}`;
  if (start.slice(0, 4) === end.slice(0, 4))
    return `${first.replace(/ \d{4}$/, "")} s.d. ${last}`;
  return `${first} s.d. ${last}`;
}

export const certificateDateToken = "[tanggal pelatihan]";
export function certificateTrainingDates(
  start: string,
  end: string,
  digital: boolean,
) {
  const parsed = new Date(`${end}T00:00:00Z`);
  if (digital) parsed.setUTCDate(parsed.getUTCDate() - 2);
  const finish = parsed.toISOString().slice(0, 10);
  if (finish < start)
    throw new Error(
      "Tanggal selesai digital setelah dikurangi 2 hari berada sebelum tanggal mulai. Periksa jadwal angkatan.",
    );
  return { start, end: finish, label: dateRangeLabel(start, finish) };
}
export function automaticCertificateNarrative(
  text: string,
  start: string,
  end: string,
) {
  const ranges = [
    dateRangeLabel(start, end),
    `${dateLabel(start)} s.d. ${dateLabel(end)}`,
  ];
  let narrative = text;
  for (const range of ranges)
    narrative = narrative.replaceAll(range, certificateDateToken);
  return narrative;
}
export function certificateNarrative(
  front: WorkspaceSettings["front"],
  start: string,
  end: string,
  digital: boolean,
) {
  // Already-issued snapshots without a date rule retain their saved content.
  if (!front.dateRule)
    return !digital && front.separatePrint
      ? front.printNarrative || front.narrative
      : front.narrative;
  if (!front.narrative.includes(certificateDateToken))
    throw new Error(
      "Gunakan [tanggal pelatihan] pada keterangan agar tanggal terisi otomatis.",
    );
  const dates = certificateTrainingDates(start, end, digital);
  return front.narrative.replaceAll(certificateDateToken, dates.label);
}

export function defaultDocumentNumberFormat(
  kind: "certificate" | "letter",
  end: string,
) {
  const months = [
    "I",
    "II",
    "III",
    "IV",
    "V",
    "VI",
    "VII",
    "VIII",
    "IX",
    "X",
    "XI",
    "XII",
  ];
  const institution = kind === "certificate" ? "BPSDMI/BDI-Medan" : "BDI-Medan";
  return `B/[isi nomor]/${institution}/DL/${months[Number(end.slice(5, 7)) - 1]}/${end.slice(0, 4)}`;
}
