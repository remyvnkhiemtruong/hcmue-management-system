import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Trash2, Calendar, Users, FolderOpen, Plus, Search } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN } from '../utils/format';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
  canDelete?: boolean;
}

interface SessionItem {
  id: string;
  name: string;
  sessionType?: string;
  status: string;
  createdAt: string;
  _count: { attendanceRecords: number };
}

export default function AttendanceSessionModal({ open, onClose, canDelete = true }: Props) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sessionType, setSessionType] = useState('CHECK_IN_OUT');
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  const normalizeText = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();

  const filteredSessions = useMemo(() => {
    const q = normalizeText(searchQuery.trim());
    if (!q) return sessions;
    return sessions.filter((s) => normalizeText(s.name).includes(q));
  }, [sessions, searchQuery]);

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
      setSearchQuery('');
      loadSessions();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Buổi điểm danh</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tạo buổi điểm danh mới hoặc chọn một buổi bên dưới để xem chi tiết và quét thẻ
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Đóng (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={handleCreate}
          className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 shrink-0"
        >
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nhập tên buổi điểm danh mới..."
              autoFocus
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20 outline-none"
            />
            <select
              value={sessionType}
              onChange={(e) => setSessionType(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 shrink-0"
            >
              <option value="CHECK_IN_OUT">Đầu ca &amp; Cuối ca (2 lượt)</option>
              <option value="SINGLE_ROUND">Điểm danh 1 lượt</option>
            </select>
            <button
              type="submit"
              disabled={!name.trim() || creating}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 text-white text-sm font-semibold transition shrink-0"
            >
              <Plus className="w-4 h-4" />
              {creating ? 'Đang tạo...' : 'Tạo buổi'}
            </button>
          </div>
        </form>

        <div className="flex flex-col flex-1 min-h-0 px-6 py-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3 shrink-0">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Danh sách buổi điểm danh ({filteredSessions.length}
              {searchQuery.trim() ? ` / ${sessions.length}` : ''})
            </div>
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nhanh theo tên buổi, ngày..."
                className="w-full pl-9 pr-8 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-200 focus:bg-white dark:focus:bg-slate-800 focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/15 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
            {loading ? (
              <div className="text-center py-12 text-sm text-slate-400">Đang tải danh sách buổi điểm danh...</div>
            ) : filteredSessions.length === 0 ? (
              <div className="text-center py-12 text-sm text-slate-400">
                {searchQuery.trim()
                  ? `Không tìm thấy buổi điểm danh nào khớp với "${searchQuery}"`
                  : 'Chưa có buổi điểm danh nào'}
              </div>
            ) : (
              filteredSessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    onClose();
                    navigate(`/admin/attendance/${s.id}`);
                  }}
                  className="group flex items-start sm:items-center justify-between gap-4 px-4 py-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#1e3a5f] hover:bg-slate-50/90 dark:hover:bg-slate-800/60 cursor-pointer transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[15px] leading-snug text-slate-900 dark:text-white break-words">
                      {s.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2 text-xs text-slate-500">
                      <span
                        className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${
                          s.sessionType === 'SINGLE_ROUND' || s.sessionType === 'FREE'
                            ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
                            : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                        }`}
                      >
                        {s.sessionType === 'SINGLE_ROUND' || s.sessionType === 'FREE' ? '1 lượt' : 'Đầu / Cuối ca'}
                      </span>
                      <span
                        className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${
                          s.status === 'OPEN'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {s.status === 'OPEN' ? 'Đang mở' : s.status === 'PAUSED' ? 'Tạm dừng' : 'Đã kết thúc'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {formatDateTimeVN(s.createdAt)}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#1e3a5f] dark:text-sky-400">
                        <Users className="w-3.5 h-3.5" />
                        {s._count.attendanceRecords} lượt
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 pt-0.5 sm:pt-0">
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
                    {canDelete && (
                      <button
                        type="button"
                        onClick={(e) => handleDelete(s, e)}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="Xóa / Lưu trữ"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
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
