import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  RefreshCw,
  Plus,
  Trash2,
  CheckCircle2,
  XCircle,
  Building2,
  DoorOpen,
  CalendarDays,
  Search,
  MapPin,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDateVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

interface RoomItem {
  id: string;
  campusId: string;
  name: string;
  capacity: number;
  isActive: boolean;
}

interface CampusItem {
  id: string;
  name: string;
  address?: string | null;
  rooms: RoomItem[];
}

const TIME_SLOTS = [
  '06g30 - 09g00',
  '09g00 - 11g30',
  '06g30 - 11g00',
  '12g30 - 15g00',
  '15g00 - 17g00',
  '12g30 - 17g00',
  '17g40 - 21g00',
  '06g30 - 17g00',
];

const FACULTIES = [
  'Khoa Toán - Tin học',
  'Khoa Công nghệ Thông tin',
  'Khoa Vật lý',
  'Khoa Hóa học',
  'Khoa Sinh học',
  'Khoa Ngữ văn',
  'Khoa Lịch sử',
  'Khoa Địa lý',
  'Khoa Tiếng Anh',
  'Khoa Tiếng Pháp',
  'Khoa Tiếng Nga',
  'Khoa Tiếng Trung',
  'Khoa Tiếng Nhật',
  'Khoa Tiếng Hàn Quốc',
  'Khoa Giáo dục Chính trị',
  'Khoa Tâm lý học',
  'Khoa Khoa học Giáo dục',
  'Khoa Giáo dục Tiểu học',
  'Khoa Giáo dục Mầm non',
  'Khoa Giáo dục Quốc phòng',
  'Khoa Giáo dục Đặc biệt',
  'Khoa Giáo dục Thể chất',
];

const UNIT_GROUPS: Array<{ label: string; items: string[] }> = [
  {
    label: 'Đảng ủy / Đoàn thể & Hội đồng',
    items: [
      'Đoàn TNCS Hồ Chí Minh Trường',
      'Hội Sinh viên Việt Nam Trường',
      'Đảng ủy',
      'Công đoàn',
      'Hội Cựu Chiến binh',
      'Hội Cựu Giáo chức',
      'Hội Cựu Người học',
      'Hội đồng Trường',
      'Ban Giám hiệu',
      'Hội đồng Khoa học và Đào tạo',
      'Hội đồng Thi đua khen thưởng',
    ],
  },
  {
    label: 'Phòng chức năng',
    items: [
      'Phòng Tổ chức - Hành chính',
      'Phòng Đào tạo',
      'Phòng Sau đại học',
      'Phòng Khảo thí và Đảm bảo chất lượng',
      'Phòng Khoa học Công nghệ và Môi trường - Tạp chí khoa học',
      'Phòng Hợp tác Quốc tế',
      'Phòng Công tác chính trị và Học sinh, sinh viên',
      'Phòng Quản trị - Thiết bị',
      'Phòng Kế hoạch - Tài chính',
      'Phòng Công nghệ Thông tin',
      'Phòng Thanh tra Đào tạo',
      'Trạm Y tế',
      'Thư viện',
      'Ký túc xá',
    ],
  },
  {
    label: 'Khoa, Tổ trực thuộc',
    items: [...FACULTIES, 'Tổ Giáo dục Nữ công'],
  },
  {
    label: 'Đoàn TNCS Hồ Chí Minh các Khoa',
    items: FACULTIES.map((f) => `Đoàn TNCS Hồ Chí Minh ${f}`),
  },
  {
    label: 'Trường, Trung tâm, Viện',
    items: [
      'Trường Trung học Thực hành',
      'Viện Nghiên cứu Giáo dục',
      'Trung tâm Giáo dục trẻ khuyết tật Thuận An',
      'Trung tâm Tiếng Pháp Châu Á - Thái Bình Dương',
      'Trung tâm Ngoại ngữ',
      'Trung tâm Tin học',
      'Trung tâm Bồi dưỡng văn hóa và Luyện thi đại học',
      'Trung tâm Hàn Quốc học',
      'Trung tâm Hợp tác và trao đổi văn hóa Việt - Nhật',
      'Trung tâm Phát triển Kỹ năng sư phạm',
      'Trung tâm Ứng dụng - Bồi dưỡng Tâm lý giáo dục',
      'Trung tâm Khảo thí',
      'Trung tâm Nghiên cứu và Ứng dụng Giáo dục STEM',
      'Trung tâm Nghiên cứu và Phát triển học liệu giáo dục',
      'Trung tâm Hỗ trợ Sinh viên và Phát triển khởi nghiệp',
      'Nhà xuất bản Đại học Sư phạm Thành phố Hồ Chí Minh',
      'Trung tâm Thể thao và giải trí',
    ],
  },
  {
    label: 'Phân hiệu & Đoàn Phân hiệu',
    items: [
      'Phân hiệu Long An',
      'Đoàn TNCS Hồ Chí Minh Phân hiệu Long An',
      'Phân hiệu Gia Lai',
      'Đoàn TNCS Hồ Chí Minh Phân hiệu Gia Lai',
    ],
  },
];

const DEFAULT_UNIT = UNIT_GROUPS[0].items[0];

const INPUT_CLS =
  'w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400 transition';

function getTodayVN(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${g('year')}-${g('month')}-${g('day')}`;
}

export default function RoomBookingPage() {
  const [tab, setTab] = useState<'BOOK' | 'LOOKUP' | 'MINE' | 'MANAGE'>('BOOK');
  const [bookings, setBookings] = useState<any[]>([]);
  const [myBookings, setMyBookings] = useState<any[]>([]);
  const [hasSearchedMine, setHasSearchedMine] = useState(false);
  const [campuses, setCampuses] = useState<CampusItem[]>([]);
  const [canManageRooms, setCanManageRooms] = useState(false);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [loadingMine, setLoadingMine] = useState(false);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [addingCampus, setAddingCampus] = useState(false);
  const [addingRoom, setAddingRoom] = useState(false);
  const [deletingCampusId, setDeletingCampusId] = useState<string | null>(null);
  const [deletingRoomId, setDeletingRoomId] = useState<string | null>(null);

  // Manage campus & room
  const [newCampusName, setNewCampusName] = useState('');
  const [newCampusAddr, setNewCampusAddr] = useState('');
  const [newRoomCampusId, setNewRoomCampusId] = useState('');
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomCap, setNewRoomCap] = useState('50');

  // Book form
  const [bookingDate, setBookingDate] = useState(() => getTodayVN());
  const [timeSlot, setTimeSlot] = useState(TIME_SLOTS[0]);
  const [selectedCampusId, setSelectedCampusId] = useState('');
  const [attendeeCount, setAttendeeCount] = useState('30');
  const [roomName, setRoomName] = useState('');
  const [unitName, setUnitName] = useState(DEFAULT_UNIT);
  const [requester, setRequester] = useState('');
  const [phone, setPhone] = useState('');
  const [studentNo, setStudentNo] = useState('');
  const [purpose, setPurpose] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Lookup filters
  const [fromDate, setFromDate] = useState(() => getTodayVN());
  const [toDate, setToDate] = useState('');
  const [filterCampus, setFilterCampus] = useState('');
  const [filterUnit, setFilterUnit] = useState('');
  const [myMssv, setMyMssv] = useState('');
  const [autoStudentNo, setAutoStudentNo] = useState('');

  const selectedCampus = useMemo(
    () => campuses.find((c) => c.id === selectedCampusId) || campuses[0] || null,
    [campuses, selectedCampusId]
  );

  const eligibleRooms = useMemo(() => {
    const rooms = selectedCampus?.rooms || [];
    const cap = Number(attendeeCount || 0);
    if (!cap) return rooms;
    return rooms.filter((r) => r.capacity >= cap);
  }, [selectedCampus, attendeeCount]);

  useEffect(() => {
    if (eligibleRooms.length > 0) {
      if (!eligibleRooms.some((r) => r.name === roomName)) {
        setRoomName(eligibleRooms[0].name);
      }
    } else {
      setRoomName('');
    }
  }, [selectedCampus?.id, attendeeCount, eligibleRooms]);

  const loadBookings = async () => {
    setLoadingBookings(true);
    try {
      const qs = new URLSearchParams({
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
        ...(filterCampus ? { campus: filterCampus } : {}),
        ...(filterUnit ? { unitName: filterUnit } : {}),
      });
      const res = await api.get(`/rooms?${qs}`);
      setBookings(res.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không tải được lịch mượn phòng');
    } finally {
      setLoadingBookings(false);
    }
  };

  const fetchMyBookingsByCode = async (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) {
      toast.error('Vui lòng nhập MSSV hoặc Mã cán bộ để tra cứu');
      return;
    }
    setLoadingMine(true);
    setHasSearchedMine(true);
    try {
      const qs = new URLSearchParams({ studentNo: trimmed });
      const res = await api.get(`/rooms?${qs}`);
      setMyBookings(res.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không tải được lịch mượn phòng của bạn');
    } finally {
      setLoadingMine(false);
    }
  };

  const loadMyBookings = async (e?: React.FormEvent) => {
    e?.preventDefault();
    await fetchMyBookingsByCode(myMssv);
  };

  const loadCatalog = async () => {
    try {
      const res = await api.get('/rooms/catalog');
      const list: CampusItem[] = res.data || [];
      setCampuses(list);
      if (list.length > 0) {
        setSelectedCampusId((prev) => (list.some((c) => c.id === prev) ? prev : list[0].id));
        setNewRoomCampusId((prev) => (list.some((c) => c.id === prev) ? prev : list[0].id));
      }
    } catch (err: any) {
      toast.error(err?.message || 'Không tải được danh sách cơ sở');
    }
  };

  useEffect(() => {
    loadCatalog();
    loadBookings();
    api
      .get<{ admin?: { username?: string; staffCode?: string | null; role?: string; isDelegatedStudent?: boolean; permissions?: Record<string, boolean> | null } }>('/auth/me')
      .then((res) => {
        const a = res?.admin;
        const role = (a?.role || '').toUpperCase();
        const isStudent = Boolean(a?.isDelegatedStudent) || role === 'SINH_VIEN';
        const isSuper = !isStudent && (a?.username === 'admin' || role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'QUAN_TRI');
        setCanManageRooms(!isStudent && Boolean(isSuper || a?.permissions?.canManageRooms));
        if (isStudent) {
          const ownMssv = String(a?.staffCode || a?.username || '').trim();
          if (ownMssv) {
            setAutoStudentNo(ownMssv);
            setMyMssv((prev) => prev || ownMssv);
            setStudentNo((prev) => prev || ownMssv);
          }
        }
      })
      .catch(() => setCanManageRooms(false));
  }, []);

  useEffect(() => {
    if (tab === 'MINE' && autoStudentNo && !hasSearchedMine) {
      void fetchMyBookingsByCode(autoStudentNo);
    }
  }, [tab, autoStudentNo, hasSearchedMine]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampus) {
      toast.error('Vui lòng chọn cơ sở');
      return;
    }
    const finalRoom = roomName.trim();
    if (!finalRoom) {
      toast.error('Vui lòng chọn hoặc nhập tên phòng');
      return;
    }
    const [startTime, endTime] = timeSlot.split(' - ');
    setSubmitting(true);
    try {
      await api.post('/rooms', {
        campus: selectedCampus.name,
        roomName: finalRoom,
        bookingDate,
        startTime: startTime || timeSlot,
        endTime: endTime || timeSlot,
        unitName,
        requester: phone ? `${requester.trim()} (${phone.trim()})` : requester.trim(),
        studentNo: studentNo.trim() || undefined,
        purpose: attendeeCount ? `[${attendeeCount} người] ${purpose.trim()}` : purpose.trim(),
      });
      toast.success('Đã gửi đăng ký mượn phòng thành công');
      setPurpose('');
      loadBookings();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi gửi đăng ký mượn phòng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (id: string, status: 'APPROVED' | 'REJECTED') => {
    if (busyBookingId) return;
    setBusyBookingId(id);
    try {
      await api.patch(`/rooms/${id}/status`, { status });
      toast.success(status === 'APPROVED' ? 'Đã duyệt lịch mượn phòng' : 'Đã từ chối lịch mượn phòng');
      await loadBookings();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi cập nhật trạng thái');
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleDeleteBooking = async (id: string) => {
    if (busyBookingId) return;
    if (!window.confirm('Xóa lịch đăng ký mượn phòng này?')) return;
    setBusyBookingId(id);
    try {
      await api.delete(`/rooms/${id}`);
      toast.success('Đã xóa lịch mượn phòng');
      await loadBookings();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi xóa lịch');
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleAddCampus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingCampus) return;
    setAddingCampus(true);
    try {
      await api.post('/rooms/campuses', { name: newCampusName.trim(), address: newCampusAddr.trim() || null });
      toast.success('Đã thêm cơ sở mới');
      setNewCampusName('');
      setNewCampusAddr('');
      await loadCatalog();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi thêm cơ sở');
    } finally {
      setAddingCampus(false);
    }
  };

  const handleDeleteCampus = async (c: CampusItem) => {
    if (deletingCampusId) return;
    if (!window.confirm(`Xóa "${c.name}" và toàn bộ phòng trực thuộc?`)) return;
    setDeletingCampusId(c.id);
    try {
      await api.delete(`/rooms/campuses/${c.id}`);
      toast.success('Đã xóa cơ sở');
      await loadCatalog();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi xóa cơ sở');
    } finally {
      setDeletingCampusId(null);
    }
  };

  const handleAddRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingRoom) return;
    setAddingRoom(true);
    try {
      await api.post('/rooms/catalog', {
        campusId: newRoomCampusId,
        name: newRoomName.trim(),
        capacity: Number(newRoomCap || 50),
      });
      toast.success('Đã thêm phòng mới');
      setNewRoomName('');
      await loadCatalog();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi thêm phòng');
    } finally {
      setAddingRoom(false);
    }
  };

  const handleDeleteRoom = async (room: RoomItem) => {
    if (deletingRoomId) return;
    if (!window.confirm(`Xác nhận xóa phòng "${room.name}"?`)) return;
    setDeletingRoomId(room.id);
    try {
      await api.delete(`/rooms/catalog/${room.id}`);
      toast.success(`Đã xóa phòng ${room.name}`);
      await loadCatalog();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi xóa phòng');
    } finally {
      setDeletingRoomId(null);
    }
  };

  const statusBadge = (status: string) => {
    if (status === 'APPROVED') {
      return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    }
    if (status === 'REJECTED') {
      return 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
    }
    return 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
  };

  const totalRooms = campuses.reduce((acc, c) => acc + (c.rooms?.length || 0), 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {canManageRooms ? 'Đăng ký & Quản lý mượn phòng' : 'Đăng ký mượn phòng'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {campuses.length} cơ sở / phân hiệu • {totalRooms} phòng hiện có
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            loadCatalog();
            loadBookings();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Làm mới
        </button>
      </div>

      {/* Tabs */}
      <div className={`grid grid-cols-2 ${canManageRooms ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2 print:hidden`}>
        {(
          [
            ['BOOK', 'Đăng ký mượn phòng'],
            ['LOOKUP', 'Tra cứu lịch mượn'],
            ['MINE', 'Đăng ký của tôi'],
            ...(canManageRooms ? [['MANAGE', 'Quản lý Cơ sở & Phòng'] as const] : []),
          ] as ReadonlyArray<readonly ['BOOK' | 'LOOKUP' | 'MINE' | 'MANAGE', string]>
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition ${
              tab === id
                ? 'bg-[#1e3a5f] text-white border-[#1e3a5f] shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: BOOK */}
      {tab === 'BOOK' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <CalendarDays className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Thông tin đăng ký mượn phòng</h2>
          </div>

          <form onSubmit={handleBook} className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Ngày sử dụng *</label>
              <input type="date" required value={bookingDate} onChange={(e) => setBookingDate(e.target.value)} className={INPUT_CLS} />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Khung giờ *</label>
              <select value={timeSlot} onChange={(e) => setTimeSlot(e.target.value)} className={INPUT_CLS}>
                {TIME_SLOTS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Cơ sở / Phân hiệu *</label>
              <select
                required
                value={selectedCampus?.id || ''}
                onChange={(e) => setSelectedCampusId(e.target.value)}
                className={INPUT_CLS}
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {selectedCampus?.address && (
                <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                  <MapPin className="w-3 h-3 shrink-0" /> {selectedCampus.address}
                </div>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Số lượng người *</label>
              <input
                type="number"
                min="1"
                required
                value={attendeeCount}
                onChange={(e) => setAttendeeCount(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Phòng *</label>
              <select required value={roomName} onChange={(e) => setRoomName(e.target.value)} className={INPUT_CLS}>
                {eligibleRooms.length === 0 ? (
                  <option value="">— Chưa có phòng phù hợp tại cơ sở này —</option>
                ) : (
                  eligibleRooms.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name} — Sức chứa {r.capacity} người
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Đơn vị *</label>
              <select value={unitName} onChange={(e) => setUnitName(e.target.value)} className={INPUT_CLS}>
                {UNIT_GROUPS.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.items.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Người phụ trách *</label>
              <input required value={requester} onChange={(e) => setRequester(e.target.value)} className={INPUT_CLS} />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Số điện thoại *</label>
              <input required value={phone} onChange={(e) => setPhone(e.target.value)} className={INPUT_CLS} />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">MSSV / Mã cán bộ</label>
              <input value={studentNo} onChange={(e) => setStudentNo(e.target.value)} className={INPUT_CLS} />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Mục đích sử dụng *</label>
              <textarea
                required
                rows={3}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div className="sm:col-span-2 flex justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold text-xs transition disabled:opacity-50"
              >
                {submitting ? 'Đang gửi...' : 'Gửi đăng ký mượn phòng'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 2: LOOKUP */}
      {tab === 'LOOKUP' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs print:hidden">
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Từ ngày</label>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={INPUT_CLS} />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Đến ngày</label>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={INPUT_CLS} />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Cơ sở</label>
              <select value={filterCampus} onChange={(e) => setFilterCampus(e.target.value)} className={INPUT_CLS}>
                <option value="">Tất cả cơ sở</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Đơn vị</label>
              <input value={filterUnit} onChange={(e) => setFilterUnit(e.target.value)} placeholder="Lọc theo đơn vị" className={INPUT_CLS} />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => loadBookings()}
                className="flex-1 py-2.5 px-3 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Search className="w-3.5 h-3.5" /> Lọc
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="py-2.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                title="In lịch"
              >
                <Printer className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-y border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Ngày & Giờ</th>
                  <th className="py-2.5 px-3 font-semibold">Cơ sở & Phòng</th>
                  <th className="py-2.5 px-3 font-semibold">Đơn vị / Người phụ trách</th>
                  <th className="py-2.5 px-3 font-semibold">Mục đích</th>
                  <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                  {canManageRooms && <th className="py-2.5 px-3 font-semibold text-right print:hidden">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loadingBookings ? (
                  <tr>
                    <td colSpan={canManageRooms ? 6 : 5} className="py-8 text-center text-slate-400">
                      Đang tải dữ liệu...
                    </td>
                  </tr>
                ) : bookings.length === 0 ? (
                  <tr>
                    <td colSpan={canManageRooms ? 6 : 5} className="py-8 text-center text-slate-400">
                      Chưa có lịch đăng ký mượn phòng nào.
                    </td>
                  </tr>
                ) : (
                  bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white">{formatDateVN(b.bookingDate)}</div>
                        <div className="text-slate-500">
                          {b.startTime} - {b.endTime}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{b.roomName}</div>
                        <div className="text-slate-500">{b.campus}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900 dark:text-white">{b.requester}</div>
                        <div className="text-slate-500">{b.unitName || '—'}</div>
                      </td>
                      <td className="py-3 px-3 max-w-xs text-slate-700 dark:text-slate-300">{b.purpose}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`px-2.5 py-0.5 rounded-full border font-semibold text-[11px] ${statusBadge(b.status)}`}>
                          {vnLabel(b.status)}
                        </span>
                      </td>
                      {canManageRooms && (
                        <td className="py-3 px-3 text-right whitespace-nowrap print:hidden">
                          <div className="inline-flex items-center gap-1">
                            {b.status !== 'APPROVED' && (
                              <button
                                type="button"
                                disabled={busyBookingId === b.id}
                                onClick={() => handleUpdateStatus(b.id, 'APPROVED')}
                                className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 disabled:opacity-40"
                                title="Duyệt"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>
                            )}
                            {b.status !== 'REJECTED' && (
                              <button
                                type="button"
                                disabled={busyBookingId === b.id}
                                onClick={() => handleUpdateStatus(b.id, 'REJECTED')}
                                className="p-1.5 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 disabled:opacity-40"
                                title="Từ chối"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyBookingId === b.id}
                              onClick={() => handleDeleteBooking(b.id)}
                              className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40"
                              title="Xóa"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: MINE */}
      {tab === 'MINE' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-xs">
          <form onSubmit={loadMyBookings} className="flex flex-wrap gap-2">
            <input
              value={myMssv}
              onChange={(e) => setMyMssv(e.target.value)}
              placeholder="Nhập MSSV / Mã cán bộ để tra cứu..."
              className={`${INPUT_CLS} max-w-sm`}
            />
            <button
              type="submit"
              disabled={loadingMine}
              className="px-4 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
            >
              {loadingMine ? 'Đang tra cứu...' : 'Tra cứu'}
            </button>
          </form>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {loadingMine ? (
              <div className="py-6 text-center text-slate-400">Đang tải danh sách đăng ký...</div>
            ) : !hasSearchedMine ? (
              <div className="py-6 text-center text-slate-400">Nhập MSSV hoặc Mã cán bộ rồi bấm Tra cứu để xem lịch đăng ký của bạn.</div>
            ) : myBookings.length === 0 ? (
              <div className="py-6 text-center text-slate-400">Không có đăng ký nào khớp.</div>
            ) : (
              myBookings.map((b) => (
                <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {b.roomName} — {b.campus}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {formatDateVN(b.bookingDate)} ({b.startTime} - {b.endTime}) • {b.purpose}
                    </div>
                  </div>
                  <span className={`px-2.5 py-0.5 rounded-full border font-semibold text-[11px] ${statusBadge(b.status)}`}>
                    {vnLabel(b.status)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: MANAGE CAMPUSES & ROOMS */}
      {tab === 'MANAGE' && canManageRooms && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          {/* Add Campus & Add Room forms */}
          <div className="space-y-4">
            <form
              onSubmit={handleAddCampus}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" /> Thêm cơ sở / phân hiệu mới
              </h3>
              <input
                required
                value={newCampusName}
                onChange={(e) => setNewCampusName(e.target.value)}
                placeholder="Tên cơ sở / phân hiệu"
                className={INPUT_CLS}
              />
              <input
                value={newCampusAddr}
                onChange={(e) => setNewCampusAddr(e.target.value)}
                placeholder="Địa chỉ"
                className={INPUT_CLS}
              />
              <button
                type="submit"
                disabled={addingCampus}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" /> {addingCampus ? 'Đang thêm...' : 'Thêm cơ sở'}
              </button>
            </form>

            <form
              onSubmit={handleAddRoom}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <DoorOpen className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" /> Thêm phòng vào cơ sở
              </h3>
              <select
                required
                value={newRoomCampusId}
                onChange={(e) => setNewRoomCampusId(e.target.value)}
                className={INPUT_CLS}
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="Tên phòng"
                  className={`${INPUT_CLS} col-span-2`}
                />
                <input
                  type="number"
                  min="1"
                  required
                  value={newRoomCap}
                  onChange={(e) => setNewRoomCap(e.target.value)}
                  placeholder="Sức chứa"
                  className={INPUT_CLS}
                />
              </div>
              <button
                type="submit"
                disabled={campuses.length === 0 || addingRoom}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" /> {addingRoom ? 'Đang thêm...' : 'Thêm phòng'}
              </button>
            </form>
          </div>

          {/* Campus & Room Directory */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Danh sách cơ sở & phòng ({campuses.length} cơ sở • {totalRooms} phòng)
            </h3>
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {campuses.map((c) => (
                <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">{c.name}</div>
                      {c.address && <div className="text-[11px] text-slate-500 mt-0.5">{c.address}</div>}
                    </div>
                    <button
                      type="button"
                      disabled={deletingCampusId === c.id}
                      onClick={() => handleDeleteCampus(c)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 shrink-0 disabled:opacity-40"
                      title="Xóa cơ sở"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {c.rooms.length === 0 ? (
                    <div className="text-[11px] text-slate-400 italic">Chưa có phòng nào</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {c.rooms.map((r) => (
                        <span
                          key={r.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-medium"
                        >
                          {r.name} ({r.capacity})
                          <button
                            type="button"
                            disabled={deletingRoomId === r.id}
                            onClick={() => handleDeleteRoom(r)}
                            className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40"
                            title="Xóa phòng"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
