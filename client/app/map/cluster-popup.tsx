import React, { useContext } from 'react';
import { Popup, useMap } from 'react-leaflet';
import { useTranslations } from 'next-intl';
import { DataContext } from './data-context';
import { ClusterFacility } from '../lib/services/facilities';

function LoadingMessage() {
  const t = useTranslations('Map');

  return (
    <div className='text-sm text-gray-500 py-2'>
      {t('loading')}
    </div>
  );
}

function FacilityList({
  facilities,
  onSelect
}: {
  facilities: ClusterFacility[],
  onSelect: (facilityId: number) => void
}) {
  return (
    <ul className='max-h-56 overflow-y-auto divide-y divide-gray-100 mt-1'>
      {facilities.map(facility => (
        <li key={facility.id}>
          <button
            type='button'
            className='w-full text-left py-2 px-1 text-sm text-gray-800
              hover:bg-gray-100 hover:text-blue-600 rounded
              transition-colors cursor-pointer'
            onClick={() => onSelect(facility.id)}
          >
            {facility.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

function ClusterPopupContent({
  facilities,
  onSelect
}: {
  facilities?: ClusterFacility[],
  onSelect: (facilityId: number) => void
}) {
  if (!facilities)
    return <LoadingMessage />;

  return <FacilityList facilities={facilities} onSelect={onSelect} />;
}

export default function ClusterPopup({
  facilities
}: {
  facilities?: ClusterFacility[]
}) {
  const map = useMap();
  const t = useTranslations('Map');
  const {
    setSelectedFacility, setIsLeftPanelVisible
  } = useContext(DataContext);

  const handleFacilitySelect = (facilityId: number) => {
    setSelectedFacility(facilityId);
    setIsLeftPanelVisible(true);
    map.closePopup();
  };

  return (
    <Popup>
      <div className='min-w-44 max-w-64'>
        <div
          className='text-xs font-semibold uppercase text-gray-500
            text-center border-gray-200'
        >
          {t('selectFacility')}
        </div>
        <ClusterPopupContent
          facilities={facilities}
          onSelect={handleFacilitySelect}
        />
      </div>
    </Popup>
  );
}
