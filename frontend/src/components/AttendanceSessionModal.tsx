import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Trash2, Calendar, Users, FolderOpen, Plus } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN } from '../utils/format';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface SessionItem {
  id: string;
  name: string;
  sessionType?: string;
  status: string;
  createdAt: string;
  _count: { attendanceRecords: number };
}

export default function AttendanceSessionModal({ open, onClose }: Props) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [sessionType, setSessionType] = useState('CHECK_IN_OUT');
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadSessions = async () => {
    setLoading(true);
    try {
      const res = await api.get<{ data: SessionItem[] }>('/attendance/sessions');
      setSessions(res.data || []);
    } catch {
      toast.error('Không thể tải danh sách buổi điểm danh');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setName('');
      loadSessions();
    }
  }, [open]);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      const res = await api.post<{ data: SessionItem }>('/attendance/sessions', {
        name: name.trim(),
        sessionType,
      });
      toast.success('Đã tạo buổi điểm danh mới');
      onClose();
      navigate(`/admin/attendance/${res.data.id}`);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tạo buổi điểm danh');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (s: SessionItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = window.confirm(
      s._count.attendanceRecords > 0
        ? `Buổi "${s.name}" đã có ${s._count.attendanceRecords} lượt điểm danh. Hệ thống sẽ chuyển sang Lưu trữ thay vì xóa vĩnh viễn. Tiếp tục?`
        : `Xác nhận xóa buổi điểm danh "${s.name}"?`
    );
    if (!ok) return;
    try {
      const res = await api.delete<{ message: string }>(`/attendance/sessions/${s.id}`);
      toast.success(res.message || 'Đã xử lý');
      loadSessions();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi xóa buổi điểm danh');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4">
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Tên buổi điểm danh</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="p-6 space-y-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên buổi điểm danh"
              autoFocus
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20 outline-none"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <select
              value={sessionType}
              onChange={(e) => setSessionType(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <option value="CHECK_IN_OUT">Đầu ca &amp; Cuối ca (2 lượt)</option>
              <option value="SINGLE_ROUND">Điểm danh 1 lượt</option>
            </select>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!name.trim() || creating}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 text-white text-sm font-semibold transition"
              >
                <Plus className="w-4 h-4" />
                {creating ? 'Đang tạo...' : 'Tạo'}
              </button>
            </div>
          </div>
        </form>

        <div className="p-6 pt-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
            Danh sách buổi điểm danh của tôi ({sessions.length})
          </div>
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {loading ? (
              <div className="text-center py-8 text-sm text-slate-400">Đang tải...</div>
            ) : sessions.length === 0 ? (
              <div className="text-center py-8 text-sm text-slate-400">Chưa có buổi điểm danh nào</div>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    onClose();
                    navigate(`/admin/attendance/${s.id}`);
                  }}
                  className="group flex items-center justify-between p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#1e3a5f] hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
                >
                  <div className="min-w-0 pr-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">{s.name}</span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                          s.sessionType === 'SINGLE_ROUND' || s.sessionType === 'FREE'
                            ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
                            : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                        }`}
                      >
                        {s.sessionType === 'SINGLE_ROUND' || s.sessionType === 'FREE' ? '1 lượt' : 'Đầu / Cuối ca'}
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                          s.status === 'OPEN'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {s.status === 'OPEN' ? 'Đang mở' : s.status === 'PAUSED' ? 'Tạm dừng' : 'Đã kết thúc'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {formatDateTimeVN(s.createdAt)}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-[#1e3a5f] dark:text-sky-400">
                        <Users className="w-3.5 h-3.5" />
                        {s._count.attendanceRecords} SV
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClose();
                        navigate(`/admin/attendance/${s.id}`);
                      }}
                      className="p-2 rounded-lg text-slate-500 hover:text-[#1e3a5f] hover:bg-slate-200/60 dark:hover:bg-slate-700"
                      title="Mở buổi điểm danh"
                    >
                      <FolderOpen className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDelete(s, e)}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title="Xóa / Lưu trữ"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
