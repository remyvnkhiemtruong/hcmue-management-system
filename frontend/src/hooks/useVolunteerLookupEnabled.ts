import { useEffect, useState } from 'react';
import { api } from '../services/api';

export const volunteerLookupChanged = 'hcmue-volunteer-lookup-changed';

export function useVolunteerLookupEnabled() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    const load = () => {
      api.get<{ enabled: boolean }>('/settings/volunteer-lookup')
        .then((result) => { if (active) setEnabled(result.enabled === true); })
        .catch(() => { if (active) setEnabled(false); });
    };
    load();
    window.addEventListener(volunteerLookupChanged, load);
    window.addEventListener('focus', load);
    return () => {
      active = false;
      window.removeEventListener(volunteerLookupChanged, load);
      window.removeEventListener('focus', load);
    };
  }, []);
  return enabled;
}
