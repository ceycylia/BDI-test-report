import { adminDownload, adminMutation } from "../admin-auth/admin-api";
import { buildCertificatePrintArchive, participantCertificateFileName } from "../../../worker/domain/certificates/download";
import { zipSync } from "fflate";

const PARTICIPANTS_PER_REQUEST = 5;

type CertificateDownloadPlan = {
  participantIds: string[];
  participants: Array<{ id: string; name: string; certificateId: string }>;
};

async function pdfBytes(path: string, body: Record<string, unknown>) {
  const blob = await adminDownload(path, {
    method: "POST",
    headers: { Accept: "application/pdf" },
    body: JSON.stringify(body),
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function prepareCertificateArchive(trainingId: string, cohortId: string, format: "digital" | "print") {
  const plan = await adminMutation<CertificateDownloadPlan>(
    "/api/admin/participants/certificates/download-plan",
    { method: "POST", body: JSON.stringify({ trainingId, cohortId }) },
  );

  if (format === "digital") {
    const files: Record<string, Uint8Array> = {};
    const usedNames = new Set<string>();
    for (const participant of plan.participants) {
      const pdf = await adminDownload(
        `/api/admin/participants/certificates/${encodeURIComponent(participant.certificateId)}/download?format=digital`,
        { headers: { Accept: "application/pdf" } },
      );
      files[participantCertificateFileName(participant.name, usedNames)] = new Uint8Array(await pdf.arrayBuffer());
    }
    return new Blob([zipSync(files, { level: 6 })], { type: "application/zip" });
  }

  const frontParts: Uint8Array[] = [];
  for (let index = 0; index < plan.participantIds.length; index += PARTICIPANTS_PER_REQUEST) {
    const participantIds = plan.participantIds.slice(index, index + PARTICIPANTS_PER_REQUEST);
    frontParts.push(await pdfBytes(
      `/api/admin/participants/certificates/download-fronts?format=${format}`,
      { trainingId, cohortId, participantIds },
    ));
  }

  const back = await pdfBytes(
    `/api/admin/participants/certificates/download-back?format=${format}`,
    { trainingId, cohortId, participantId: plan.participantIds[0] },
  );
  return buildCertificatePrintArchive(frontParts, back);
}
