import { useAutoDismiss } from "../ui/useAutoDismiss";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import {
  adminMutation,
  adminQuery,
  adminUpload,
} from "../../features/admin-auth/admin-api";
import { ModalPortal } from "../ui/ModalPortal";
import {
  automaticCertificateNarrative,
  certificateDateToken,
  dateRangeLabel,
  type WorkspaceSettings,
} from "../../../worker/domain/certificates/workspace-types";

type Props = {
  trainingId: string;
  cohortId: string;
  sortName: "asc" | "desc";
  onApplied: () => Promise<void>;
};
export function CertificateControls({
  trainingId,
  cohortId,
  sortName,
  onApplied,
}: Props) {
  const [settings, setSettings] = useState<WorkspaceSettings | null>(null);
  const [dialog, setDialog] = useState<
    | "front"
    | "materials"
    | "officials"
    | "certificateNumber"
    | "letterNumber"
    | null
  >(null);
  const [draft, setDraft] = useState<WorkspaceSettings | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState<string | null>(null);
  useAutoDismiss(success, setSuccess);
  useEffect(() => {
    let active = true;
    setSettings(null);
    setDialog(null);
    setError("");
    setSuccess(null);
    setBusy(false);
    if (trainingId && cohortId)
      void adminQuery<{ settings: WorkspaceSettings }>(
        `/api/admin/participants/document-settings?trainingId=${encodeURIComponent(trainingId)}&cohortId=${encodeURIComponent(cohortId)}`,
      )
        .then((result) => {
          if (active) {
            setSettings(result.settings);
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [trainingId, cohortId]);
  function open(section: typeof dialog) {
    if (settings) {
      setDraft(structuredClone(settings));
      setDialog(section);
      setError("");
      setSuccess(null);
    }
  }
  async function save() {
    if (!draft || !dialog || busy) return;
    setBusy(true);
    setError("");
    try {
      if (dialog === "certificateNumber" || dialog === "letterNumber") {
        const kind = dialog === "certificateNumber" ? "certificate" : "letter";
        await adminMutation(
          "/api/admin/participants/document-settings/numbering",
          {
            method: "PUT",
            body: JSON.stringify({
              trainingId,
              cohortId,
              kind,
              format:
                kind === "certificate"
                  ? draft.training.certificateFormat
                  : draft.training.letterFormat,
              start:
                kind === "certificate"
                  ? draft.numbering.certificateStart
                  : draft.numbering.letterStart,
            }),
          },
        );
      } else
        await adminMutation("/api/admin/participants/document-settings", {
          method: "PUT",
          body: JSON.stringify({
            trainingId,
            cohortId,
            settings: draft,
            section: dialog,
          }),
        });
      setSettings(draft);
      setDialog(null);
      setSuccess("Pengaturan disimpan.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Pengaturan gagal disimpan.");
    } finally {
      setBusy(false);
    }
  }
  async function apply(kind: "certificate" | "letter") {
    if (busy || !settings) return;
    setBusy(true);
    setError("");
    setSuccess(null);
    try {
      const result = await adminMutation<{ updated: number }>(
        "/api/admin/participants/document-settings/apply",
        {
          method: "POST",
          body: JSON.stringify({ trainingId, cohortId, kind, sortName }),
        },
      );
      await onApplied();
      setSuccess(
        `${result.updated} ${kind === "certificate" ? "sertifikat" : "surat keterangan"} berhasil diperbarui.`,
      );
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Dokumen gagal diterapkan.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function upload(official: "bdi" | "pusdiklat", file: File) {
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.set("signature", file);
      const result = await adminUpload<{ key: string }>(
        `/api/admin/participants/document-settings/signature/${official}`,
        form,
      );
      setDraft((current) =>
        current
          ? {
              ...current,
              officials: {
                ...current.officials,
                [official]: {
                  ...current.officials[official],
                  signature: result.key,
                },
              },
            }
          : current,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unggah gagal.");
    } finally {
      setBusy(false);
    }
  }
  const disabled = !settings || busy;
  return (
    <>
      <div className="certificate-config-cards">
        <section className="certificate-config-card">
          <h3>Sertifikat</h3>
          <div className="certificate-config-actions">
            <div className="row-actions">
              <button
                className="button button--secondary"
                disabled={disabled}
                onClick={() => open("front")}
              >
                Halaman Depan
              </button>
              <button
                className="button button--secondary"
                disabled={disabled}
                onClick={() => open("materials")}
              >
                Halaman Belakang
              </button>
              <button
                className="button button--secondary"
                disabled={disabled}
                onClick={() => open("officials")}
              >
                Tanda Tangan
              </button>
              <button
                className="button button--secondary"
                disabled={disabled}
                onClick={() => open("certificateNumber")}
              >
                Nomor Sertifikat
              </button>
            </div>
            <button
              className="button certificate-apply-button"
              disabled={disabled}
              onClick={() => void apply("certificate")}
            >
              {busy ? "Memproses…" : "Terapkan"}
            </button>
          </div>
        </section>
        <section className="certificate-config-card">
          <h3>Surat Keterangan</h3>
          <div className="certificate-config-actions">
            <button
              className="button button--secondary"
              disabled={disabled}
              onClick={() => open("letterNumber")}
            >
              Format & Nomor Awal
            </button>
            <button
              className="button certificate-apply-button"
              disabled={disabled}
              onClick={() => void apply("letter")}
            >
              {busy ? "Memproses…" : "Terapkan"}
            </button>
          </div>
        </section>
      </div>
      {!dialog && error && (
        <p className="form-message is-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="form-message is-success" role="status">
          {success}
        </p>
      )}
      {dialog && draft && (
        <ModalPortal onClose={() => setDialog(null)} blocked={busy}>
          <section
            className="participant-modal certificate-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="certificate-config-title"
          >
            <header className="participant-modal__header">
              <h2 id="certificate-config-title">
                {dialog === "front"
                  ? "Halaman Depan"
                  : dialog === "materials"
                    ? "Halaman Belakang"
                    : dialog === "certificateNumber"
                      ? "Nomor Sertifikat"
                      : dialog === "letterNumber"
                        ? "Nomor Surat Keterangan"
                        : "Tanda Tangan"}
              </h2>
              <button
                className="participant-modal__close"
                aria-label="Tutup pengaturan"
                disabled={busy}
                onClick={() => setDialog(null)}
              >
                <X />
              </button>
            </header>
            <div className="participant-modal__form certificate-config-form">
              {(dialog === "certificateNumber" ||
                dialog === "letterNumber") && (
                <>
                  <label>
                    Format Nomor
                    <input
                      value={
                        dialog === "certificateNumber"
                          ? draft.training.certificateFormat
                          : draft.training.letterFormat
                      }
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          training: {
                            ...draft.training,
                            [dialog === "certificateNumber"
                              ? "certificateFormat"
                              : "letterFormat"]: event.target.value,
                          },
                        })
                      }
                    />
                    <small>Gunakan [isi nomor] sebagai nomor urut.</small>
                  </label>
                  <label>
                    Nomor Awal
                    <input
                      inputMode="numeric"
                      value={
                        dialog === "certificateNumber"
                          ? draft.numbering.certificateStart
                          : draft.numbering.letterStart
                      }
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          numbering: {
                            ...draft.numbering,
                            [dialog === "certificateNumber"
                              ? "certificateStart"
                              : "letterStart"]: event.target.value.replace(
                              /\D/gu,
                              "",
                            ),
                          },
                        })
                      }
                    />
                  </label>
                  <p>
                    Contoh{" "}
                    {(dialog === "certificateNumber"
                      ? draft.training.certificateFormat
                      : draft.training.letterFormat
                    ).replaceAll(
                      "[isi nomor]",
                      (dialog === "certificateNumber"
                        ? draft.numbering.certificateStart
                        : draft.numbering.letterStart) || "[isi nomor]",
                    )}
                  </p>
                </>
              )}
              {dialog === "front" && (
                <>
                  <label>
                    Dasar penerbitan
                    <textarea
                      rows={5}
                      value={draft.front.declaration}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          front: {
                            ...draft.front,
                            declaration: e.target.value,
                          },
                        })
                      }
                    />
                  </label>
                  <label>
                    Keterangan pelatihan
                    <textarea
                      rows={5}
                      value={draft.front.narrative.replaceAll(
                        certificateDateToken,
                        dateRangeLabel(
                          draft.cohortDates.start,
                          draft.cohortDates.end,
                        ),
                      )}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          front: {
                            ...draft.front,
                            narrative: automaticCertificateNarrative(
                              e.target.value,
                              draft.cohortDates.start,
                              draft.cohortDates.end,
                            ),
                          },
                        })
                      }
                    />
                  </label>
                </>
              )}
              {dialog === "materials" && (
                <>
                  <p>Isi terjemahan bahasa Inggris untuk setiap mata diklat.</p>
                  {draft.materials.map((m, i) => (
                    <label key={m.id}>
                      <span>
                        {m.name} · {m.jp} JP
                      </span>
                      <input
                        aria-label={`Bahasa Inggris ${m.name}`}
                        value={m.english}
                        disabled={busy}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            materials: draft.materials.map((item, index) =>
                              index === i
                                ? { ...item, english: e.target.value }
                                : item,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                </>
              )}
              {dialog === "officials" && (
                <>
                  {(["digitalSigner", "printSigner"] as const).map((key) => (
                    <fieldset key={key}>
                      <legend>
                        {key === "digitalSigner"
                          ? "Digital berdesain · halaman depan"
                          : "Cetak putih · halaman depan"}
                      </legend>
                      {(["pusdiklat", "bdi"] as const).map((who) => (
                        <label className="toggle-row" key={who}>
                          <input
                            type="radio"
                            name={key}
                            checked={draft.training[key] === who}
                            onChange={() =>
                              setDraft({
                                ...draft,
                                training: { ...draft.training, [key]: who },
                              })
                            }
                          />
                          {who === "bdi" ? "Kepala BDI" : "Kepala Pusdiklat"}
                        </label>
                      ))}
                    </fieldset>
                  ))}
                  <p>
                    Halaman belakang memakai tanda tangan Kepala BDI. Kepala
                    Pusdiklat pada versi cetak menyediakan ruang tanda tangan
                    basah.
                  </p>
                  <details>
                    <summary>Data Pejabat</summary>
                    {(["bdi", "pusdiklat"] as const).map((who) => (
                      <fieldset key={who}>
                        <legend>
                          {who === "bdi" ? "Kepala BDI" : "Kepala Pusdiklat"}
                        </legend>
                        {(
                          [
                            ["name", "Nama"],
                            ["title", "Jabatan"],
                            ["nip", "NIP"],
                            ["place", "Tempat penandatanganan"],
                          ] as const
                        ).map(([key, label]) => (
                          <label key={key}>
                            {label}
                            <input
                              value={draft.officials[who][key]}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  officials: {
                                    ...draft.officials,
                                    [who]: {
                                      ...draft.officials[who],
                                      [key]: e.target.value,
                                    },
                                  },
                                })
                              }
                            />
                          </label>
                        ))}
                        <label>
                          Foto tanda tangan (PNG/JPG)
                          <input
                            type="file"
                            accept="image/png,image/jpeg"
                            disabled={busy}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void upload(who, file);
                            }}
                          />
                          {draft.officials[who].signature && (
                            <small>Foto tanda tangan tersimpan.</small>
                          )}
                        </label>
                      </fieldset>
                    ))}
                  </details>
                </>
              )}
              {error && (
                <p className="form-message is-error" role="alert">
                  {error}
                </p>
              )}
              <footer className="participant-modal__actions">
                <button
                  className="button button--secondary"
                  disabled={busy}
                  onClick={() => setDialog(null)}
                >
                  Batal
                </button>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  {busy ? "Menyimpan…" : "Simpan"}
                </button>
              </footer>
            </div>
          </section>
        </ModalPortal>
      )}
    </>
  );
}
