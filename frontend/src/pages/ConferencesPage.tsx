import React, { useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  CalendarDays,
  Plus,
  Archive,
  ExternalLink,
  Trash2,
  Pencil,
  ScanLine,
  Armchair,
  Search,
  MapPin,
  Users,
  CheckCircle2,
  Presentation,
  Radio,
  Copy,
  Clock,
  Crown,
  Link2,
  X,
} from 'lucide-react';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { formatDateVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

const STATUS_BADGE: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  OPEN: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  CLOSED: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  ARCHIVED: 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400',
};

const STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Nháp' },
  { value: 'OPEN', label: 'Đang mở' },
  { value: 'CLOSED', label: 'Đã kết thúc' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ' },
];

interface ConferenceFormState {
  code: string;
  name: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  location: string;
  description: string;
  status: string;
  welcomeTitle: string;
  stageLabel: string;
  enablePublicSeatLookup: boolean;
  trackMaterials: boolean;
  showLookupQrOnLive: boolean;
}

const EMPTY_FORM: ConferenceFormState = {
  code: '',
  name: '',
  eventDate: '',
  startTime: '07:30',
  endTime: '11:30',
  location: '',
  description: '',
  status: 'DRAFT',
  welcomeTitle: '',
  stageLabel: 'SÂN KHẤU / ĐOÀN CHỦ TỌA',
  enablePublicSeatLookup: true,
  trackMaterials: false,
  showLookupQrOnLive: false,
};

export default function ConferencesPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isManager = Boolean(!outlet?.isDelegatedStudent);

  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ConferenceFormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Clone modal
  const [cloneSource, setCloneSource] = useState<any | null>(null);
  const [cloneForm, setCloneForm] = useState({
    code: '',
    name: '',
    eventDate: '',
    copyParticipants: true,
    copySeats: true,
  });
  const [cloning, setCloning] = useState(false);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const r = await api.get('/conferences');
      setItems(r.data || []);
    } catch (e: any) {
      if (!silent) toast.error(e.message || 'Không thể tải danh sách Hội nghị');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const socket = getSocket();
    let timer: number | null = null;
    const refresh = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(true), 450);
    };
    const events = [
      'conference:created',
      'conference:updated',
      'conference:opened',
      'conference:closed',
      'conference:deleted',
      'conference:participants_updated',
      'conference:participant_checked_in',
      'conference:participant_checkin_cancelled',
      'conference:seats_updated',
    ];
    events.forEach((ev) => socket.on(ev, refresh));
    return () => {
      if (timer) window.clearTimeout(timer);
      events.forEach((ev) => socket.off(ev, refresh));
    };
  }, []);

  const openCreateModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (item: any) => {
    const s = (item.settings && typeof item.settings === 'object' ? item.settings : {}) as Record<string, any>;
    setEditingId(item.id);
    setForm({
      code: item.code || '',
      name: item.name || '',
      eventDate: item.eventDate ? new Date(item.eventDate).toISOString().slice(0, 10) : '',
      startTime: item.startTime || '',
      endTime: item.endTime || '',
      location: item.location || '',
      description: item.description || '',
      status: item.status || 'DRAFT',
      welcomeTitle: s.welcomeTitle || '',
      stageLabel: s.stageLabel || 'SÂN KHẤU / ĐOÀN CHỦ TỌA',
      enablePublicSeatLookup: s.enablePublicSeatLookup !== false,
      trackMaterials: Boolean(s.trackMaterials),
      showLookupQrOnLive: Boolean(s.showLookupQrOnLive),
    });
    setModalOpen(true);
  };

  const openCloneModal = (item: any) => {
    setCloneSource(item);
    setCloneForm({
      code: `${item.code}-COPY`,
      name: `${item.name} (Bản sao)`,
      eventDate: item.eventDate ? new Date(item.eventDate).toISOString().slice(0, 10) : '',
      copyParticipants: true,
      copySeats: true,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const payload = {
        code: form.code,
        name: form.name,
        eventDate: form.eventDate || null,
        startTime: form.startTime || null,
        endTime: form.endTime || null,
        location: form.location,
        description: form.description,
        status: form.status,
        settings: {
          welcomeTitle: form.welcomeTitle,
          stageLabel: form.stageLabel,
          enablePublicSeatLookup: form.enablePublicSeatLookup,
          trackMaterials: form.trackMaterials,
          showLookupQrOnLive: form.showLookupQrOnLive,
        },
      };
      if (editingId) {
        await api.patch(`/conferences/${editingId}`, payload);
        toast.success('Đã cập nhật thông tin Hội nghị');
      } else {
        await api.post('/conferences', payload);
        toast.success('Đã tạo Hội nghị mới');
      }
      setModalOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await load(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể lưu Hội nghị');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloneSource || cloning) return;
    setCloning(true);
    try {
      const res = await api.post(`/conferences/${cloneSource.id}/clone`, cloneForm);
      toast.success(res.message || 'Đã nhân bản Hội nghị');
      setCloneSource(null);
      await load(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể nhân bản Hội nghị');
    } finally {
      setCloning(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    try {
      await api.patch(`/conferences/${id}/status`, { status });
      toast.success(`Đã chuyển trạng thái sang "${vnLabel(status)}"`);
      await load(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể đổi trạng thái');
    }
  };

  const remove = async (item: any) => {
    if (deletingId) return;
    const count = item.totalParticipants ?? item._count?.participants ?? 0;
    const ok = window.confirm(
      `Xác nhận xóa vĩnh viễn Hội nghị "${item.name}" (${item.code})?\n` +
        `• Toàn bộ ${count.toLocaleString('vi-VN')} đại biểu và lịch sử điểm danh của Hội nghị này sẽ bị xóa.\n` +
        `• Hồ sơ cán bộ/sinh viên và thẻ RFID trong hệ thống vẫn được giữ nguyên.`
    );
    if (!ok) return;
    setDeletingId(item.id);
    try {
      await api.delete(`/conferences/${item.id}`);
      toast.success(`Đã xóa Hội nghị "${item.name}"`);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (e: any) {
      toast.error(e.message || 'Không thể xóa Hội nghị');
    } finally {
      setDeletingId(null);
    }
  };

  const copyLookupLink = (code: string) => {
    const url = `${window.location.origin}/conference-seat/${encodeURIComponent(code)}`;
    navigator.clipboard?.writeText(url);
    toast.success('Đã sao chép liên kết tra cứu vị trí ngồi cho đại biểu');
  };

  const stats = useMemo(() => {
    const totalConfs = items.length;
    const openConfs = items.filter((i) => i.status === 'OPEN').length;
    const totalParticipants = items.reduce((acc, i) => acc + (i.totalParticipants ?? i._count?.participants ?? 0), 0);
    const totalCheckedIn = items.reduce((acc, i) => acc + (i.checkedInCount ?? i.participants?.length ?? 0), 0);
    return { totalConfs, openConfs, totalParticipants, totalCheckedIn };
  }, [items]);

  const statusCounts = useMemo(() => {
    const m: Record<string, number> = { ALL: items.length, OPEN: 0, DRAFT: 0, CLOSED: 0, ARCHIVED: 0 };
    for (const i of items) {
      if (m[i.status] !== undefined) m[i.status]++;
    }
    return m;
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(item.name || '').toLowerCase().includes(q) ||
        String(item.code || '').toLowerCase().includes(q) ||
        String(item.location || '').toLowerCase().includes(q) ||
        String(item.description || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Quản lý Hội nghị</h1>
        </div>
        {isManager && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-4 py-2.5 text-xs font-semibold text-white transition"
          >
            <Plus className="h-4 w-4" /> Tạo Hội nghị
          </button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Tổng Hội nghị</span>
            <Presentation className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{stats.totalConfs}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Đang mở điểm danh</span>
            <ScanLine className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-600 tabular-nums">{stats.openConfs}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Tổng đại biểu</span>
            <Users className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.totalParticipants.toLocaleString('vi-VN')}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Đã điểm danh</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-600 tabular-nums">
            {stats.totalCheckedIn.toLocaleString('vi-VN')}
            <span className="ml-1.5 text-xs font-medium text-slate-400">
              ({stats.totalParticipants > 0 ? Math.round((stats.totalCheckedIn / stats.totalParticipants) * 100) : 0}%)
            </span>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'ALL', label: 'Tất cả' },
            { key: 'OPEN', label: 'Đang mở' },
            { key: 'DRAFT', label: 'Nháp' },
            { key: 'CLOSED', label: 'Đã kết thúc' },
            { key: 'ARCHIVED', label: 'Lưu trữ' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                statusFilter === tab.key
                  ? 'bg-[#1e3a5f] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label} ({statusCounts[tab.key] ?? 0})
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã, tên, địa điểm..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
          />
        </div>
      </div>

      {/* Conference Cards */}
      {loading ? (
        <div className="grid gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-32 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <Presentation className="h-8 w-8 text-slate-300 mx-auto" />
          <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {items.length === 0 ? 'Chưa có Hội nghị nào' : 'Không tìm thấy Hội nghị phù hợp'}
          </div>
          {items.length === 0 && isManager && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Tạo Hội nghị đầu tiên
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map((item) => {
            const totalP = item.totalParticipants ?? item._count?.participants ?? 0;
            const checkedP = item.checkedInCount ?? 0;
            const seatsP = item.assignedSeatsCount ?? 0;
            const pct = totalP > 0 ? Math.round((checkedP / totalP) * 100) : 0;
            const timeText = item.startTime
              ? `${item.startTime}${item.endTime ? ` – ${item.endTime}` : ''}`
              : null;

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {item.code}
                      </span>
                      <Link
                        to={`/admin/conferences/${item.id}`}
                        className="font-bold text-slate-900 dark:text-white hover:text-[#1e3a5f] dark:hover:text-sky-400 transition truncate"
                      >
                        {item.name}
                      </Link>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[item.status] || STATUS_BADGE.DRAFT}`}>
                        {vnLabel(item.status)}
                      </span>
                      {item.hasSeatMapConfig && (
                        <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                          Đã thiết kế sơ đồ
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {item.eventDate ? formatDateVN(item.eventDate) : 'Chưa có ngày'}
                      </span>
                      {timeText && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {timeText}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {item.location || 'Chưa có địa điểm'}
                      </span>
                    </div>
                    {item.description && (
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{item.description}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isManager && (
                      <select
                        value={item.status}
                        onChange={(e) => setStatus(item.id, e.target.value)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                      >
                        {STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <Link
                      to={`/admin/conferences/${item.id}/scan`}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white transition"
                      title="Màn hình quét điểm danh"
                    >
                      <ScanLine className="h-3.5 w-3.5" /> Quét
                    </Link>
                    <Link
                      to={`/admin/conferences/${item.id}/live`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-2.5 py-1.5 text-xs font-semibold text-white transition"
                      title="Mở màn hình Live trình chiếu tình hình check-in"
                    >
                      <Radio className="h-3.5 w-3.5" /> Live
                    </Link>
                    <Link
                      to={`/admin/conferences/${item.id}/seats`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                      title="Sơ đồ vị trí ngồi"
                    >
                      <Armchair className="h-3.5 w-3.5" /> Ghế
                    </Link>
                    <Link
                      to={`/admin/conferences/${item.id}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] px-3 py-1.5 text-xs font-semibold text-white transition"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Chi tiết
                    </Link>
                    <button
                      type="button"
                      title="Sao chép link tra cứu chỗ ngồi cho đại biểu"
                      onClick={() => copyLookupLink(item.code)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:text-sky-600 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Link2 className="h-4 w-4" />
                    </button>
                    {isManager && (
                      <>
                        <button
                          type="button"
                          title="Nhân bản Hội nghị"
                          onClick={() => openCloneModal(item)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:text-[#1e3a5f] hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="Chỉnh sửa Hội nghị"
                          onClick={() => openEditModal(item)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:text-[#1e3a5f] hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        {item.status !== 'ARCHIVED' && (
                          <button
                            type="button"
                            title="Lưu trữ Hội nghị"
                            onClick={() => setStatus(item.id, 'ARCHIVED')}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Xóa Hội nghị"
                          disabled={deletingId === item.id}
                          onClick={() => remove(item)}
                          className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400 dark:hover:bg-rose-950/70"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Progress Bar & Stats */}
                <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3 text-slate-500 dark:text-slate-400">
                    <span>
                      Tổng đại biểu:{' '}
                      <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                        {totalP.toLocaleString('vi-VN')}
                      </strong>
                    </span>
                    <span>
                      Đã điểm danh:{' '}
                      <strong className="text-emerald-600 tabular-nums">{checkedP.toLocaleString('vi-VN')}</strong>
                    </span>
                    {(item.vipTotal ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold tabular-nums">
                        <Crown className="h-3 w-3" /> VIP: {item.vipCheckedIn ?? 0}/{item.vipTotal}
                      </span>
                    )}
                    {(item.staffTotal ?? 0) > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-medium tabular-nums">
                        Cán bộ: {(item.staffCheckedIn ?? 0).toLocaleString('vi-VN')}/{item.staffTotal.toLocaleString('vi-VN')}
                      </span>
                    )}
                    {(item.studentTotal ?? 0) > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-medium tabular-nums">
                        Sinh viên: {(item.studentCheckedIn ?? 0).toLocaleString('vi-VN')}/{item.studentTotal.toLocaleString('vi-VN')}
                      </span>
                    )}
                    <span>
                      Đã gán ghế:{' '}
                      <strong className="text-slate-700 dark:text-slate-300 tabular-nums">
                        {seatsP.toLocaleString('vi-VN')}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2 min-w-[160px] flex-1 max-w-xs">
                    <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums w-9 text-right">{pct}%</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => !submitting && setModalOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {editingId ? 'Chỉnh sửa thông tin Hội nghị' : 'Tạo Hội nghị mới'}
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Mã Hội nghị *</label>
                <input
                  required
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="VD: HN2026-01"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Trạng thái</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Tên Hội nghị *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Nhập tên đầy đủ của Hội nghị..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Ngày tổ chức</label>
                <input
                  type="date"
                  value={form.eventDate}
                  onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Giờ bắt đầu</label>
                  <input
                    type="time"
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Giờ kết thúc</label>
                  <input
                    type="time"
                    value={form.endTime}
                    onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Địa điểm</label>
                <input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="VD: Hội trường B, cơ sở An Dương Vương"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Mô tả / Ghi chú</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Nội dung, thành phần tham dự, lưu ý tổ chức..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* Advanced Conference Display Settings */}
              <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5">
                <div className="font-bold text-slate-700 dark:text-slate-200">Cài đặt trình chiếu &amp; vận hành</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Lời chào trên Màn hình Live
                    </label>
                    <input
                      value={form.welcomeTitle}
                      onChange={(e) => setForm({ ...form, welcomeTitle: e.target.value })}
                      placeholder="Chào mừng đại biểu tham dự Hội nghị"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Nhãn khu vực Sân khấu
                    </label>
                    <input
                      value={form.stageLabel}
                      onChange={(e) => setForm({ ...form, stageLabel: e.target.value })}
                      placeholder="SÂN KHẤU / ĐOÀN CHỦ TỌA"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.enablePublicSeatLookup}
                      onChange={(e) => setForm({ ...form, enablePublicSeatLookup: e.target.checked })}
                    />
                    <span>Cho phép đại biểu tự tra cứu vị trí ngồi</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.trackMaterials}
                      onChange={(e) => setForm({ ...form, trackMaterials: e.target.checked })}
                    />
                    <span>Theo dõi phát tài liệu / quà</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.showLookupQrOnLive}
                      onChange={(e) => setForm({ ...form, showLookupQrOnLive: e.target.checked })}
                    />
                    <span>Hiện mã QR tra cứu ghế trên Màn hình Live</span>
                  </label>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
              >
                {submitting ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : 'Tạo Hội nghị'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Clone Conference Modal */}
      {cloneSource && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => !cloning && setCloneSource(null)}
        >
          <form
            onSubmit={handleClone}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Copy className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" /> Nhân bản Hội nghị
              </h2>
              <button type="button" onClick={() => !cloning && setCloneSource(null)} className="p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-slate-600 dark:text-slate-300">
              Sao chép từ: <strong>{cloneSource.name}</strong> (<span className="font-mono">{cloneSource.code}</span>) — bao gồm cài đặt &amp; sơ đồ hội trường.
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Mã Hội nghị mới *</label>
                <input
                  required
                  value={cloneForm.code}
                  onChange={(e) => setCloneForm({ ...cloneForm, code: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Tên Hội nghị mới *</label>
                <input
                  required
                  value={cloneForm.name}
                  onChange={(e) => setCloneForm({ ...cloneForm, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Ngày tổ chức mới</label>
                <input
                  type="date"
                  value={cloneForm.eventDate}
                  onChange={(e) => setCloneForm({ ...cloneForm, eventDate: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cloneForm.copyParticipants}
                  onChange={(e) => setCloneForm({ ...cloneForm, copyParticipants: e.target.checked })}
                />
                <span>Sao chép toàn bộ danh sách đại biểu (đặt lại trạng thái chưa điểm danh)</span>
              </label>
              {cloneForm.copyParticipants && (
                <label className="flex items-center gap-2 cursor-pointer pl-5">
                  <input
                    type="checkbox"
                    checked={cloneForm.copySeats}
                    onChange={(e) => setCloneForm({ ...cloneForm, copySeats: e.target.checked })}
                  />
                  <span>Giữ nguyên vị trí ghế ngồi đã phân bổ</span>
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" disabled={cloning} onClick={() => setCloneSource(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                Hủy
              </button>
              <button type="submit" disabled={cloning} className="px-5 py-2 rounded-xl bg-[#1e3a5f] text-white font-semibold disabled:opacity-50">
                {cloning ? 'Đang nhân bản...' : 'Nhân bản ngay'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
