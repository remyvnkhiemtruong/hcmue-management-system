import { useState, type FormEvent } from 'react';
import { Download, Plus, UserMinus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../services/api';

type Group = { id: string; name: string; description: string | null; maxPerShift: number | null; volunteerDays?: number | string | null };
type Registration = { id: string; groupId: string | null; student: { studentNo: string; fullName: string } };
type Shift = { id: string; activityId: string; groups: Group[]; registrations: Registration[] };

export async function exportShiftRoster(activityId: string, shiftId?: string) {
  try {
    const query = shiftId ? `?shiftId=${encodeURIComponent(shiftId)}` : '';
    const blob = await api.get<Blob>(`/activities/${activityId}/shifts/export${query}`);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = shiftId ? 'danh-sach-nhom-trong-ca.xlsx' : 'danh-sach-ca-theo-nhom.xlsx';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Không thể xuất danh sách');
  }
}

export function ShiftGroupRoster({
  shift,
  onChange,
  readOnly = false,
}: {
  shift: Shift;
  onChange: () => Promise<void>;
  readOnly?: boolean;
}) {
  const [draft, setDraft] = useState<{ id?: string; name: string; description: string; limit: string; volunteerDays: string } | null>(null);
  const [studentNo, setStudentNo] = useState('');
  const [newGroupId, setNewGroupId] = useState('');
  const [busy, setBusy] = useState(false);
  const endpoint = `/activities/shifts/${shift.id}`;
  const groups = Array.isArray(shift?.groups) ? shift.groups : [];
  const registrations = Array.isArray(shift?.registrations) ? shift.registrations : [];
  const sections = [...groups, { id: null, name: 'Chưa phân nhóm', description: null, maxPerShift: null, volunteerDays: null }];

  const save = async (operation: () => Promise<unknown>, closeForm = false) => {
    setBusy(true);
    try {
      await operation();
      if (closeForm) setDraft(null);
      await onChange();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể cập nhật nhóm');
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    const data = {
      name: draft.name,
      description: draft.description || null,
      maxPerShift: draft.limit ? Number(draft.limit) : null,
      volunteerDays: draft.volunteerDays.trim() !== '' ? Number(draft.volunteerDays) : null,
    };
    void save(() => draft.id ? api.patch(`${endpoint}/groups/${draft.id}`, data) : api.post(`${endpoint}/groups`, data), true);
  };

  const field = 'w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

  return (
    <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Nhóm công việc ({groups.length})</h3>
        {!readOnly && (
          <div className="flex flex-wrap gap-3">
            <button type="button" className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400" onClick={() => exportShiftRoster(shift.activityId, shift.id)}>
              <Download className="size-3.5" /> Excel ca này
            </button>
            <button type="button" disabled={busy} onClick={() => setDraft({ name: '', description: '', limit: '', volunteerDays: '' })} className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400">
              <Plus className="size-3.5" /> Thêm nhóm
            </button>
          </div>
        )}
      </div>
      {!readOnly && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          const value = studentNo.trim();
          if (!value || busy) return;
          void save(async () => {
            await api.post(`${endpoint}/registrations`, { studentNo: value, groupId: newGroupId || null });
            setStudentNo('');
            toast.success('Đã bổ sung sinh viên vào ca');
          });
        }}>
          <label className="grid gap-1 font-medium">
            MSSV
            <input required maxLength={50} placeholder="Nhập MSSV" value={studentNo} onChange={(e) => setStudentNo(e.target.value)} className={field} />
          </label>
          {groups.length > 0 && <label className="grid gap-1 font-medium">
            Nhóm trong ca
            <select value={newGroupId} onChange={(event) => setNewGroupId(event.target.value)} className={field}>
              <option value="">Chưa phân nhóm</option>
              {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>}
          <button type="submit" disabled={busy || !studentNo.trim()} className="rounded-lg bg-[#1e3a5f] px-3 py-2 font-semibold text-white disabled:opacity-50">
            Bổ sung sinh viên
          </button>
        </form>
      )}
      {!readOnly && draft && (
        <form onSubmit={submit} className="grid grid-cols-1 items-end gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2 xl:grid-cols-[2fr_2fr_1fr_1fr_auto_auto] dark:bg-slate-800/50">
          <label className="grid min-w-0 gap-1">Tên nhóm<input required maxLength={200} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={field} /></label>
          <label className="grid min-w-0 gap-1">Mô tả<input maxLength={1000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className={field} /></label>
          <label className="grid min-w-0 gap-1">Chỉ tiêu<input type="number" min="1" max="2147483647" placeholder="Không giới hạn" value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: e.target.value })} className={field} /></label>
          <label className="grid min-w-0 gap-1">Ngày TN<input type="number" min="0" max="30" step="0.25" placeholder="Theo hoạt động" value={draft.volunteerDays} onChange={(e) => setDraft({ ...draft, volunteerDays: e.target.value })} className={field} /></label>
          <button type="submit" disabled={busy} className="rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] px-3 py-2 font-semibold text-white disabled:opacity-50">Lưu nhóm</button>
          <button type="button" disabled={busy} onClick={() => setDraft(null)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50">Hủy</button>
        </form>
      )}
      {sections.map((group) => {
        const members = registrations.filter((member) => member.groupId === group.id);
        if (!group.id && !members.length) return null;
        const pct = group.maxPerShift ? Math.min(100, Math.round((members.length / group.maxPerShift) * 100)) : null;
        const isFull = group.maxPerShift !== null && members.length >= group.maxPerShift;
        return (
          <section key={group.id ?? 'unassigned'} className={`overflow-hidden rounded-lg border ${
            group.id ? 'border-emerald-200 dark:border-emerald-900' : 'border-amber-200 dark:border-amber-900'
          }`}>
            <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${
              group.id ? 'bg-emerald-50 text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100'
                : 'bg-amber-50 text-amber-950 dark:bg-amber-950/50 dark:text-amber-100'
            }`}>
              <h4 className="flex flex-wrap items-center gap-2 font-bold">
                {group.name}
                <span className={`rounded-full px-2 py-0.5 font-semibold tabular-nums ${
                  isFull
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-black/5 dark:bg-white/10'
                }`}>
                  {members.length}{group.maxPerShift === null ? '' : `/${group.maxPerShift}`} SV{pct !== null ? ` (${pct}%)` : ''}
                </span>
                {group.id !== null && group.volunteerDays !== null && group.volunteerDays !== undefined && (
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800 font-semibold tabular-nums dark:bg-sky-950/60 dark:text-sky-300">
                    {Number(group.volunteerDays)} ngày TN
                  </span>
                )}
              </h4>
              {!readOnly && group.id !== null && (
                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setDraft({
                        id: group.id!,
                        name: group.name,
                        description: group.description ?? '',
                        limit: group.maxPerShift?.toString() ?? '',
                        volunteerDays:
                          group.volunteerDays !== null && group.volunteerDays !== undefined
                            ? String(Number(group.volunteerDays))
                            : '',
                      })
                    }
                    className="text-sky-700 dark:text-sky-400"
                  >
                    Sửa
                  </button>
                  <button type="button" disabled={busy} onClick={() => {
                    if (window.confirm(`Xóa nhóm "${group.name}"? Thành viên sẽ chuyển về Chưa phân nhóm.`)) {
                      void save(() => api.delete(`${endpoint}/groups/${group.id}`));
                    }
                  }} className="text-rose-600 dark:text-rose-400">Xóa</button>
                </div>
              )}
            </div>
            {group.description && <p className="px-3 pt-2 text-slate-600 dark:text-slate-300">{group.description}</p>}
            {members.length > 0 ? (
              <ul className="grid gap-1.5 bg-slate-50 p-2 lg:grid-cols-2 dark:bg-slate-800/50">
                {members.map(({ id, student }) => (
                  <li key={id} className="flex flex-wrap items-center justify-between gap-1.5 rounded-md bg-white px-2 py-1 dark:bg-slate-900">
                    <span>{student.fullName} <span className="text-slate-500">({student.studentNo})</span></span>
                    {!readOnly && (
                      <div className="flex flex-wrap items-center gap-2">
                        {groups.length > 0 && (
                          <select aria-label={`Nhóm của ${student.fullName}`} className={`${field} max-w-44`} value={group.id ?? ''} disabled={busy}
                            onChange={(e) => {
                              const groupId = e.target.value || null;
                              void save(() => api.patch(`${endpoint}/registrations/${id}/group`, { groupId }));
                            }}>
                            <option value="">Chưa phân nhóm</option>
                            {groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                          </select>
                        )}
                        <button type="button" disabled={busy} aria-label={`Xóa ${student.fullName} khỏi ca`}
                          className="inline-flex items-center gap-1 px-1 py-1 font-medium text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-400"
                          onClick={() => {
                            if (!window.confirm(`Xóa ${student.fullName} (${student.studentNo}) khỏi ca này?`)) return;
                            void save(async () => {
                              await api.delete(`${endpoint}/registrations/${id}`);
                              toast.success('Đã xóa sinh viên khỏi ca');
                            });
                          }}>
                          <UserMinus className="size-3.5" /> Xóa khỏi ca
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="px-3 py-2 text-slate-600 dark:text-slate-300">Chưa có sinh viên</p>}
          </section>
        );
      })}
    </div>
  );
}
