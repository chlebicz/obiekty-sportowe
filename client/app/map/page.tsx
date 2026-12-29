'use client';

import React, { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { FaceFrownIcon } from '@heroicons/react/24/outline';
import { ServicesProvider } from '../lib/context';
import ApiClient from '../lib/api-client';
import Navbar from './navbar';
import LeftPanel from './left-panel';
import dynamic from 'next/dynamic';
import { DataContext } from './data-context';
import { LatLngBounds, SortingOption } from '../lib/services/facilities';

const MapContents = dynamic(() => import('./map'), {
  ssr: false
});

export default function MapPage() {
  const [isError, setIsError] = useState(false);
  const t = useTranslations('ErrorScreen');

  const [selectedFacility, setSelectedFacility] = useState<number | undefined>(
    undefined
  );

  const [mapBounds, setMapBounds] = useState<LatLngBounds>();

  const [searchValue, setSearchValue] = useState('');  
  const [sortingOption, setSortingOption] = useState<SortingOption>('name');

  const [selectedFilters, setSelectedFilters] = useState<string[]>([]);
  const [
    selectedServiceTypes, setSelectedServiceTypes
  ] = useState<string[]>([]);
  const [selectedCards, setSelectedCards] = useState<string[]>([]);

  const [isLeftPanelVisible, setIsLeftPanelVisible] = useState(false);

  useEffect(() => {
    ApiClient.isApiOnline()
      .then((online) => {
        if (!online) setIsError(true);
      })
      .catch(() => setIsError(true));
  }, []);

  if (isError)
    return (
      <div className='flex justify-center items-center h-screen flex-col gap-3 text-center px-2'>
        <FaceFrownIcon className='w-14 h-14' />
        {t('error')}
      </div>
    );

  return (
    <main className='flex flex-col h-screen w-full'>
      <ServicesProvider>
        <DataContext.Provider value={{
          selectedFacility, setSelectedFacility,
          searchParams: {
            mapBounds, setMapBounds,

            searchValue, setSearchValue,

            selectedFilters, setSelectedFilters,
            selectedServiceTypes, setSelectedServiceTypes,
            selectedCards, setSelectedCards,

            sortingOption, setSortingOption
          },
          isLeftPanelVisible, setIsLeftPanelVisible
        }}>
          <Navbar />

          <div className='flex flex-1 min-h-0'>
            <LeftPanel />
            <MapContents />
          </div>
        </DataContext.Provider>
      </ServicesProvider>
    </main>
  );
}
