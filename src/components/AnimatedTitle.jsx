
import React from 'react';
import defaultLogo from '../assets/Logo.png';
import './AnimatedTitle.css';

export default function AnimatedTitle({ size = 'hero', ariaLabel, logoUrl, siteName }) {
  const alt = ariaLabel || (siteName ? `${siteName} Logo` : 'Site Logo')
  const src = logoUrl || defaultLogo
  return (
    <div
      className={`vnx-title ${size}`}
      aria-label={alt}
      role="img"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '72px' }}
    >
      <img src={src} alt={alt} className="vnx-logo" style={{height: '64px', width: 'auto', objectFit: 'contain', margin: 'auto 0'}} />
    </div>
  );
}
