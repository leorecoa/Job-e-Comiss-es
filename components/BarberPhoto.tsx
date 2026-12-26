import React, { useState } from 'react';
import { BarberOption } from '../types';
import { getBarberPhotoUrl } from '../services/barberPhoto';

export const BarberPhoto: React.FC<{ barber: BarberOption; size?: 'compact' | 'booking' }> = ({ barber, size = 'compact' }) => {
  const url = getBarberPhotoUrl(barber);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <span className={`flex ${size === 'booking' ? 'ui-booking-barber-avatar h-20 w-20 rounded-full sm:h-24 sm:w-24' : 'h-11 w-11 rounded-md bg-[var(--accent-soft)]'} shrink-0 items-center justify-center overflow-hidden`}>
      {url && failedUrl !== url
        ? <img src={url} alt={`Foto de ${barber.name}`} className="h-full w-full object-cover" onError={() => setFailedUrl(url)} />
        : <span role="img" aria-label={`Foto indisponível: ${barber.name}`} className={`font-display font-bold ${size === 'booking' ? 'ui-booking-barber-initial text-3xl' : 'text-base'}`}>{barber.name.trim().charAt(0).toUpperCase() || '?'}</span>}
    </span>
  );
};
