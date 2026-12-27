import React from 'react';
import landscape from '../../assets/Vamasundari-Park.webp';
import portrait from '../../assets/Vamasundari-Park-portrait.webp';

export function CampusPhoto({ alt }) {
  return (
    <>
      <picture>
        <source media="(orientation: portrait)" srcSet={portrait} />
        <img src={landscape} alt={alt} fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" />
      </picture>
      <div className="photo-scrim absolute inset-0" aria-hidden="true"></div>
    </>
  );
}
