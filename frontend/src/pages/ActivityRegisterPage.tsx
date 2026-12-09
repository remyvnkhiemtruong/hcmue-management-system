import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import PublicLayout from '../layouts/PublicLayout';
import { api } from '../services/api';
import { formatDateVN } from '../utils/format';

export default function ActivityRegisterPage() {
  const { id } = useParams<{ id: string }>();
  const [activity, setActivity] = useState<{ name: string; description?: string; activityDate?: string; status: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [registered, setRegistered] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setActivity(null);
    setRegistered(false);
    api.get(`/activities/public/${id}`)
      .then((response) => { if (active) setActivity(response.data || response.activity); })
      .catch((error) => { if (active) toast.error(error.message || 'Không thể tải hoạt động'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  const register = async () => {
    if (!id || submitting || registered) return;
    setSubmitting(true);
    try {
      const response = await api.post(`/activities/public/${id}/register`);
      setRegistered(true);
      toast.success(response.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể đăng ký hoạt động');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout title={activity?.name || 'Đăng ký hoạt động tình nguyện'}>
      {loading ? <p>Đang tải hoạt động…</p> : activity ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm dark:border-slate-800 dark:bg-slate-900">
          {activity.activityDate && <p>{formatDateVN(activity.activityDate)}</p>}
          {activity.description && <p className="whitespace-pre-wrap">{activity.description}</p>}
          {activity.status === 'REGISTRATION_OPEN' && !registered ? (
            <button type="button" onClick={register} disabled={submitting} className="rounded-lg bg-[#1e3a5f] px-4 py-2 font-semibold text-white disabled:opacity-50">
              {submitting ? 'Đang đăng ký…' : 'Đăng ký bằng tài khoản của tôi'}
            </button>
          ) : <p>{registered ? 'Bạn đã đăng ký hoạt động này.' : 'Hoạt động đã đóng đăng ký.'}</p>}
        </div>
      ) : <p>Không tìm thấy hoạt động.</p>}
      <Link to="/admin/portal" className="text-sm font-medium underline">Về lịch hoạt động</Link>
    </PublicLayout>
  );
}
