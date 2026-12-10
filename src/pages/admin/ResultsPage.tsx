import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCheck, Eye, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { adminDownload, adminMutation, adminQuery } from "../../features/admin-auth/admin-api";
import { ModalPortal } from "../../components/ui/ModalPortal";
import { IconActionButton } from "../../components/ui/IconActionButton";
import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { SearchInput } from "../../components/ui/SearchInput";
import { useAutoDismiss } from "../../components/ui/useAutoDismiss";
import { ActiveYearIndicator, useActiveYear, withActiveYear } from "../../features/active-year/ActiveYearProvider";
import { fundingSourceLabel, useActiveFundingSource } from "../../features/funding-source/ActiveFundingSourceProvider";
import { ADMIN_PAGE_SIZE, Pagination, type PaginationMeta } from "../../components/ui/Pagination";

type ResultRow = {
  id: string; name: string; batch_id: string; batch_name: string; training_id: string; training_name: string;
  training_session_id: string; material_id: string; material_name: string; cohort_id: string; cohort_name: string;
  pre_score: number | null; post_score: number | null; remedial_1_score: number | null;
  remedial_2_score: number | null; final_post_score: number | null; passing_score: number;
  result_status: "LULUS" | "BELUM_LULUS" | "BELUM_POST" | "BELUM_PRE" | "SEDANG_MENGERJAKAN";
};

type ManualScoreField = {
  stage: "PRE" | "POST" | "REMEDIAL_1" | "REMEDIAL_2";
  label: string;
  score: number | null;
};

type FilterOptions = {
  trainings: Array<{ id: string; name: string }>;
  materials: Array<{ id: string; training_id: string; name: string }>;
  cohorts: Array<{ id: string; training_id: string; name: string }>;
};

function exportFileName(trainingName: string) {
  const name = trainingName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLocaleLowerCase("id-ID");
  return `hasil-tes-${name || "pelatihan"}.xlsx`;
}

function applyManualScores(row: ResultRow, scores: Array<{ stage: ManualScoreField["stage"]; score: number }>): ResultRow {
  const next = { ...row };
  for (const item of scores) {
    if (item.stage === "PRE") next.pre_score = item.score;
    if (item.stage === "POST") next.post_score = item.score;
    if (item.stage === "REMEDIAL_1") next.remedial_1_score = item.score;
    if (item.stage === "REMEDIAL_2") next.remedial_2_score = item.score;
  }

  const postScores = [next.post_score, next.remedial_1_score, next.remedial_2_score]
    .filter((score): score is number => score !== null);
  next.final_post_score = postScores.length ? Math.max(...postScores) : null;
  next.result_status = next.pre_score === null
    ? "BELUM_PRE"
    : next.final_post_score === null
      ? "BELUM_POST"
      : next.final_post_score >= next.passing_score
        ? "LULUS"
        : "BELUM_LULUS";
  return next;
}

function resultRowKey(row: ResultRow) {
  return `${row.id}:${row.batch_id}:${row.training_session_id}`;
}

function isSameResultRow(row: ResultRow, target: ResultRow) {
  return row.id === target.id
    && row.batch_id === target.batch_id
    && row.training_session_id === target.training_session_id;
}

function resultDetailUrl(row: ResultRow) {
  const query = new URLSearchParams({
    batchId: row.batch_id,
    trainingSessionId: row.training_session_id,
  });
  return `/admin/hasil/${row.id}?${query}`;
}

export function ResultsPage() {
  const navigate = useNavigate();
  const { activeYear } = useActiveYear();
  const { activeFundingSource } = useActiveFundingSource();
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({ trainings: [], materials: [], cohorts: [] });
  const [search, setSearch] = useState("");
  const [trainingId, setTrainingId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [cohortId, setCohortId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: ADMIN_PAGE_SIZE, total: 0, totalPages: 1 });
  const [error, setError] = useState<string | null>(null);
  useAutoDismiss(error, setError);
  const [scoreTarget, setScoreTarget] = useState<ResultRow | null>(null);
  const [manualScoreFields, setManualScoreFields] = useState<ManualScoreField[] | null>(null);
  const [manualScores, setManualScores] = useState<Record<string, string>>({});
  const [savingScore, setSavingScore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const resultRequestSequence = useRef(0);

  const load = useCallback(async (params: URLSearchParams, requestedPage = 1) => {
    const requestId = ++resultRequestSequence.current;
    const query = new URLSearchParams(params);
    query.set("year", String(activeYear));
    query.set("page", String(requestedPage));
    query.set("limit", String(ADMIN_PAGE_SIZE));
    try {
      const data = await adminQuery<{ results: ResultRow[]; pagination: PaginationMeta }>(`/api/admin/results?${query}`);
      if (requestId !== resultRequestSequence.current) return;
      setRows(data.results);
      setPagination(data.pagination);
    } catch (reason) {
      if (requestId !== resultRequestSequence.current) return;
      throw reason;
    }
  }, [activeYear]);
  const currentParams = useCallback(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (trainingId) params.set("trainingId", trainingId);
    if (materialId) params.set("materialId", materialId);
    if (cohortId) params.set("cohortId", cohortId);
    if (status) params.set("status", status);
    return params;
  }, [search, trainingId, materialId, cohortId, status]);
  const openScoreModal = async (row: ResultRow) => {
    setError(null);
    setScoreTarget(row);
    setManualScoreFields(null);
    setManualScores({});
    try {
      const params = new URLSearchParams({ batchId: row.batch_id, trainingSessionId: row.training_session_id });
      const data = await adminQuery<{ fields: ManualScoreField[] }>(`/api/admin/results/participants/${row.id}/manual-score-plan?${params}`);
      setManualScoreFields(data.fields);
      setManualScores(Object.fromEntries(data.fields.map((field) => [field.stage, field.score === null ? "" : String(field.score)])));
    } catch (reason) {
      setScoreTarget(null);
      setError(reason instanceof Error ? reason.message : "Input nilai tidak dapat dibuka.");
    }
  };
  const saveManualScore = async () => {
    if (!scoreTarget || !manualScoreFields) return;
    const scores = manualScoreFields.map((field) => {
      const rawScore = manualScores[field.stage]?.trim() ?? "";
      return { stage: field.stage, score: rawScore === "" ? Number.NaN : Number(rawScore) };
    });
    if (scores.some((item) => !Number.isFinite(item.score) || item.score < 0 || item.score > 100)) { setError("Nilai harus berada di antara 0 dan 100."); return; }
    setSavingScore(true); setError(null);
    try {
      await adminMutation(`/api/admin/results/participants/${scoreTarget.id}/manual-scores`, {
        method: "PUT",
        body: JSON.stringify({
          batchId: scoreTarget.batch_id,
          trainingSessionId: scoreTarget.training_session_id,
          scores,
        }),
      });
      const updatedRow = applyManualScores(scoreTarget, scores);
      setRows((current) => {
        if (status && updatedRow.result_status !== status) {
          return current.filter((row) => !isSameResultRow(row, scoreTarget));
        }
        return current.map((row) => isSameResultRow(row, scoreTarget) ? updatedRow : row);
      });
      setScoreTarget(null);
      try {
        await load(currentParams(), page);
      } catch (reason) {
        setError(reason instanceof Error
          ? `Nilai sudah tersimpan, tetapi daftar terbaru gagal dimuat: ${reason.message}`
          : "Nilai sudah tersimpan, tetapi daftar terbaru gagal dimuat.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Nilai gagal disimpan.");
    } finally { setSavingScore(false); }
  };
  useEffect(() => {
    setTrainingId(""); setMaterialId(""); setCohortId("");
    void adminQuery<FilterOptions>(withActiveYear("/api/admin/results/options", activeYear))
      .then(setFilterOptions)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Pilihan filter tidak dapat dimuat."));
  }, [activeYear]);
  useEffect(() => { setPage(1); }, [search, trainingId, materialId, cohortId, status]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(currentParams(), page).catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "Filter gagal diterapkan."),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [currentParams, load, page]);

  useEffect(() => {
    let pollingTimer: number | null = null;
    const refreshSilently = () => {
      if (document.visibilityState !== "visible") return;
      void load(currentParams(), page).catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "Hasil peserta tidak dapat diperbarui."),
      );
    };
    const startPolling = () => {
      if (pollingTimer !== null) window.clearInterval(pollingTimer);
      if (document.visibilityState === "visible") {
        pollingTimer = window.setInterval(refreshSilently, 5_000);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshSilently();
      startPolling();
    };
    const handleFocus = () => refreshSilently();

    startPolling();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    return () => {
      if (pollingTimer !== null) window.clearInterval(pollingTimer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
  }, [currentParams, load, page]);

  const materials = useMemo(() => filterOptions.materials.filter((material) => material.training_id === trainingId), [filterOptions.materials, trainingId]);
  const cohorts = useMemo(() => filterOptions.cohorts.filter((cohort) => cohort.training_id === trainingId), [filterOptions.cohorts, trainingId]);
  const exportUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (trainingId) params.set("trainingId", trainingId);
    if (materialId) params.set("materialId", materialId);
    if (cohortId) params.set("cohortId", cohortId);
    if (status) params.set("status", status);
    params.set("year", String(activeYear));
    return `/api/admin/results/export?${params}`;
  }, [activeYear, search, trainingId, materialId, cohortId, status]);
  const selectedTrainingName = useMemo(() => filterOptions.trainings.find((training) => training.id === trainingId)?.name ?? "Pelatihan", [filterOptions.trainings, trainingId]);
  const exportResults = async () => {
    if (!trainingId || exporting) return;
    setError(null);
    setExporting(true);
    try {
      const file = await adminDownload(exportUrl, { method: "GET" });
      const href = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = href;
      link.download = exportFileName(selectedTrainingName);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Hasil tes tidak dapat diexport.");
    } finally {
      setExporting(false);
    }
  };

  return <>
    <header className="admin-page-header"><div><p className="section-label">Tes & Hasil</p><h1>Hasil peserta</h1><ActiveYearIndicator /></div><div className="page-header-actions">{trainingId ? <button className="button" type="button" disabled={exporting} onClick={() => void exportResults()}>{exporting ? "Menyiapkan…" : "Export Hasil Tes"}</button> : <span title="Pilih pelatihan terlebih dahulu."><button className="button" type="button" disabled aria-disabled="true">Export Hasil Tes</button></span>}{!trainingId && <small className="muted">Pilih pelatihan terlebih dahulu.</small>}</div></header>
    <nav className="catalog-tabs test-result-tabs" aria-label="Bagian tes dan hasil"><Link to="/admin/pelatihan"><ClipboardCheck />Pelaksanaan Tes</Link><Link className="is-active" to="/admin/hasil" aria-current="page"><Eye />Lihat Hasil</Link></nav>
    <section className="panel result-filters"><label>Cari nama<SearchInput value={search} onValueChange={setSearch} placeholder="Nama peserta" /></label><label>Pelatihan<SearchableSelect value={trainingId} placeholder="Semua pelatihan" options={filterOptions.trainings.map((training) => ({ value: training.id, label: training.name }))} onValueChange={(value) => { setTrainingId(value); setMaterialId(""); setCohortId(""); }} /></label><label>Materi<SearchableSelect disabled={!trainingId} value={materialId} placeholder={trainingId ? "Semua materi" : "Pilih pelatihan terlebih dahulu"} options={materials.map((material) => ({ value: material.id, label: material.name }))} onValueChange={setMaterialId} /></label><label>Angkatan<SearchableSelect disabled={!trainingId} value={cohortId} placeholder={trainingId ? "Semua angkatan" : "Pilih pelatihan terlebih dahulu"} options={cohorts.map((cohort) => ({ value: cohort.id, label: `${cohort.name} · ${fundingSourceLabel(activeFundingSource)}` }))} onValueChange={setCohortId} /></label><label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Semua</option><option value="LULUS">Lulus</option><option value="BELUM_LULUS">Belum lulus</option><option value="BELUM_POST">Belum mulai Post-Test</option><option value="BELUM_PRE">Belum mulai Pre-Test</option><option value="SEDANG_MENGERJAKAN">Sedang mengerjakan</option></select></label></section>
    {error && <p className="form-message is-error" role="alert">{error}</p>}
    <div className="results-table-wrap">
      <table className="results-table">
        <thead><tr><th>Peserta</th><th>Pelatihan · Materi · Angkatan</th><th>Status</th><th>Pre</th><th>Post</th><th>Rem 1</th><th>Rem 2</th><th>Final</th><th>Aksi</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={resultRowKey(row)}>
          <td><strong className="result-participant-name" title={row.name}>{row.name}</strong></td>
          <td><span className="result-training-name" title={row.training_name}>{row.training_name}</span><small className="result-material-name" title={`${row.material_name} · ${row.cohort_name}`}>{row.material_name} · {row.cohort_name}</small></td>
          <td><span className={`status-badge result-${row.result_status.toLowerCase()}`}>{row.result_status.replaceAll("_", " ")}</span></td>
          <td>{row.pre_score ?? "—"}</td><td>{row.post_score ?? "—"}</td><td>{row.remedial_1_score ?? "—"}</td><td>{row.remedial_2_score ?? "—"}</td><td><strong>{row.final_post_score ?? "—"}</strong></td>
          <td className="result-actions"><IconActionButton action="edit" label={`Input atau koreksi nilai ${row.name}`} onClick={() => void openScoreModal(row)} /><IconActionButton action="detail" label={`Lihat detail hasil ${row.name}`} onClick={() => navigate(resultDetailUrl(row))} /></td>
        </tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p className="muted">Belum ada peserta yang sesuai filter.</p>}
    <Pagination pagination={pagination} itemLabel="hasil peserta" onPageChange={setPage} />
    {scoreTarget && <ModalPortal onClose={() => !savingScore && setScoreTarget(null)} blocked={savingScore}><section className="participant-modal score-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="manual-score-title"><header className="participant-modal__header"><div><p className="section-label">Tindakan pengelola</p><h2 id="manual-score-title">Input nilai peserta</h2><p>{scoreTarget.name}</p></div><button type="button" className="participant-modal__close" aria-label="Tutup input nilai" disabled={savingScore} onClick={() => setScoreTarget(null)}><X /></button></header>{manualScoreFields ? <form className="participant-modal__form" onSubmit={(event) => { event.preventDefault(); void saveManualScore(); }}><p className="score-adjustment-help">Nilai disimpan pada tahap yang sesuai. Nilai final dan status kelulusan akan dihitung ulang menggunakan aturan yang berlaku.</p>{manualScoreFields.map((field, index) => <label key={field.stage}>{field.label}<input type="number" min="0" max="100" step="0.01" required autoFocus={index === 0} value={manualScores[field.stage] ?? ""} onChange={(event) => setManualScores((current) => ({ ...current, [field.stage]: event.target.value }))} /></label>)}<footer className="participant-modal__actions"><button type="button" className="button button--secondary" disabled={savingScore} onClick={() => setScoreTarget(null)}>Batal</button><button className="button" disabled={savingScore}>{savingScore ? "Menyimpan…" : "Simpan nilai"}</button></footer></form> : <div className="participant-modal__form"><p className="muted">Menyiapkan tahap nilai…</p></div>}</section></ModalPortal>}
  </>;
}
