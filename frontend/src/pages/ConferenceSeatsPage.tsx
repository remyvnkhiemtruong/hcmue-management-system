import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../services/api';
import { toast } from 'sonner';

export default function ConferenceSeatsPage() {
  const { id = '' } = useParams();
  const [participants, setParticipants] = useState<any[]>([]);
  const load = () => api.get(`/conferences/${id}/participants`).then((r) => setParticipants(r.data || [])).catch((e) => toast.error(e.message));
  useEffect(() => { load(); }, [id]);
  const update = async (participantId: string, seatCode: string) => { try { await api.patch(`/conferences/${id}/participants/${participantId}/seat`, { seatCode }); load(); } catch (e: any) { toast.error(e.message); } };
  return <div className="space-y-5"><div><Link to={`/admin/conferences/${id}`} className="text-xs font-semibold text-[#1e3a5f]">← Chi tiết Hội nghị</Link><h1 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">Sơ đồ vị trí ngồi</h1><p className="text-sm text-slate-500">Gán mã ghế cho participant và giữ snapshot theo Hội nghị.</p></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{participants.map((p) => <div key={p.id} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><div className="font-semibold text-slate-900 dark:text-white">{p.fullNameSnapshot || p.student.fullName}</div><div className="mt-1 text-xs text-slate-500">{p.employeeCodeSnapshot || p.student.studentNo} · {p.departmentSnapshot || p.student.department || '—'}</div><input value={p.seatCode || ''} onChange={(e) => update(p.id, e.target.value)} onBlur={(e) => update(p.id, e.target.value)} placeholder="Mã ghế, ví dụ A001" className="mt-3 w-full rounded-xl border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" /></div>)}</div></div>;
}
