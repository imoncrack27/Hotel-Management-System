import { useState } from 'react';
import { api, today, isOwner } from './lib';

export default function Backup({ ctx }) {
  const [last, setLast] = useState(localStorage.getItem('lodgedesk_last_backup'));
  const days = last ? Math.round((Date.parse(today()) - Date.parse(last)) / 864e5) : null;
  if (!isOwner()) return null;

  const run = async () => {
    try {
      const data = await api('/backup');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = `jade-mountain-backup-${today()}.json`; a.click();
      URL.revokeObjectURL(url);
      localStorage.setItem('lodgedesk_last_backup', today()); setLast(today());
      ctx.toast('Backup downloaded');
    } catch (e) { ctx.toast(e.message, true); }
  };

  return (
    <div className="card">
      <div className="bar"><h2>Data backup</h2><button className="btn" onClick={run}>Download backup</button></div>
      <p className="mute">Saves all rooms, bookings and payments in one file. Keep it somewhere safe, such as Google Drive or a USB stick.</p>
      <p style={{ fontWeight: 600, color: last && days <= 7 ? 'var(--av)' : 'var(--mt)' }}>
        {last ? `Last backup from this device: ${last}${days > 7 ? ' (over a week ago, time for a new one)' : ''}` : 'No backup has been downloaded from this device yet.'}
      </p>
    </div>
  );
}
