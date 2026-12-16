import React, { useState, useEffect } from 'react';
import { X, Save, UserCog } from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';

export interface AdminProfile {
  username: string;
  fullName: string;
  role?: string;
  staffCode?: string | null;
  position?: string | null;
  department?: string | null;
  email?: string | null;
  phone?: string | null;
  mustChangePassword?: boolean;
  isDelegatedStudent?: boolean;
}

interface Props {
  open: boolean;
  admin: AdminProfile | null;
  onClose: () => void;
  onUpdated: (admin: AdminProfile) => void;
}

export default function AdminProfileModal({ open, admin, onClose, onUpdated }: Props) {
  const [fullName, setFullName] = useState('');
  const [staffCode, setStaffCode] = useState('');
  const [position, setPosition] = useState('');
  const [department, setDepartment] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && admin) {
      setFullName(admin.fullName || '');
      setStaffCode(admin.staffCode || '');
      setPosition(admin.position || '');
      setDepartment(admin.department || '');
      setEmail(admin.email || '');
      setPhone(admin.phone || '');
    }
  }, [open, admin]);

  if (!open) return null;
  const isStudent = Boolean(admin?.isDelegatedStudent || admin?.role === 'SINH_VIEN');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = isStudent
        ? { phone: phone || null }
        : {
            fullName,
            staffCode: staffCode || null,
            position: position || null,
            department: department || null,
            email: email || null,
            phone: phone || null,
          };
      const res = await api.patch<{ admin: AdminProfile; message: string }>('/auth/profile', payload);
      toast.success(res.message || 'Đã cập nhật thông tin');
      onUpdated(res.admin);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật thông tin');
    } finally {
      setSaving(false);
    }
  };

  const readonlyCls =
    'bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-not-allowed';
  const editableCls =
    'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4">
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <UserCog className="w-5 h-5 text-[#1e3a5f] dark:text-sky-400" />
            <span>{isStudent ? 'Thông tin tài khoản' : 'Thông tin tài khoản quản trị'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Họ và tên {!isStudent && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="text"
                required={!isStudent}
                disabled={isStudent}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Họ và tên"
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400 ${
                  isStudent ? readonlyCls : editableCls
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isStudent ? 'Mã số sinh viên' : 'Mã cán bộ / Mã quản trị'}
              </label>
              <input
                type="text"
                value={staffCode}
                disabled={isStudent}
                onChange={(e) => setStaffCode(e.target.value)}
                placeholder={isStudent ? 'Mã số sinh viên' : 'Mã cán bộ'}
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400 ${
                  isStudent ? readonlyCls : editableCls
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Chức vụ
              </label>
              <input
                type="text"
                value={position}
                disabled={isStudent}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Chức vụ"
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400 ${
                  isStudent ? readonlyCls : editableCls
                }`}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Phòng ban / Đơn vị
              </label>
              <input
                type="text"
                value={department}
                disabled={isStudent}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Đơn vị công tác"
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400 ${
                  isStudent ? readonlyCls : editableCls
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Email
              </label>
              <input
                type="email"
                value={email}
                disabled={isStudent}
                onChange={(e) => setEmail(e.target.value)}
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400 ${
                  isStudent ? readonlyCls : editableCls
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Số điện thoại
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400 ${editableCls}`}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? 'Đang lưu...' : 'Lưu thông tin'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
