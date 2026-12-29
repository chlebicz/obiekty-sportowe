import React from 'react';
import '@testing-library/jest-dom';
import { render, fireEvent, screen } from '@testing-library/react';
import MapContents from '@/app/map/map';
import { DataContext } from '@/app/map/data-context';
import useFacilities from '@/app/hooks/useFacilities';
import { MapObj } from '@/app/lib/services/facilities';

let mockZoom = 9;
const mockMaxZoom = 18;
const mockSetView = jest.fn();
const mockClosePopup = jest.fn();

const mockMap = {
  getZoom: () => mockZoom,
  getMaxZoom: () => mockMaxZoom,
  getCenter: () => ({ lat: 52.2297, lng: 21.0122 }),
  getBounds: () => ({
    getSouthWest: () => ({ lat: 52.2, lng: 21.0 }),
    getNorthEast: () => ({ lat: 52.3, lng: 21.1 }),
  }),
  setView: mockSetView,
  closePopup: mockClosePopup,
};

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

jest.mock('../app/hooks/useLocation', () => ({
  __esModule: true,
  default: () => ({ requestLocation: jest.fn() }),
}));

jest.mock('../app/hooks/useFacilities', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('../app/map/map-wrapper', () => {
  function MockMapWrapper({
    children,
    eventHandlers,
  }: {
    children: React.ReactNode;
    eventHandlers: Record<string, (e: { target: typeof mockMap }) => void>;
  }) {
    React.useEffect(() => {
      eventHandlers.ready({ target: mockMap });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return <div data-testid='map-wrapper'>{children}</div>;
  }

  return {
    __esModule: true,
    default: MockMapWrapper,
  };
});

jest.mock('leaflet', () => ({
  divIcon: (opts: unknown) => opts,
}));

jest.mock('react-leaflet', () => ({
  useMap: () => mockMap,
  Marker: ({
    children,
    eventHandlers,
  }: {
    children?: React.ReactNode;
    eventHandlers?: { click?: () => void };
  }) => (
    <div data-testid='marker' onClick={() => eventHandlers?.click?.()}>
      {children}
    </div>
  ),
  Popup: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='popup'>{children}</div>
  ),
}));

const mockedUseFacilities = useFacilities as jest.MockedFunction<
  typeof useFacilities
>;

function renderMap({
  setSelectedFacility = jest.fn(),
  setIsLeftPanelVisible = jest.fn(),
} = {}) {
  const contextValue = {
    selectedFacility: undefined,
    setSelectedFacility,
    isLeftPanelVisible: false,
    setIsLeftPanelVisible,
    searchParams: {
      mapBounds: undefined,
      setMapBounds: jest.fn(),
      searchValue: '',
      setSearchValue: jest.fn(),
      selectedFilters: [],
      setSelectedFilters: jest.fn(),
      selectedServiceTypes: [],
      setSelectedServiceTypes: jest.fn(),
      selectedCards: [],
      setSelectedCards: jest.fn(),
      sortingOption: 'name' as const,
      setSortingOption: jest.fn(),
    },
  };

  return render(
    <DataContext.Provider value={contextValue}>
      <MapContents />
    </DataContext.Provider>
  );
}

describe('MapContents cluster click behavior', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockZoom = 9;
  });

  it('zooms in and does not render popup when below max zoom', () => {
    const clusterObj: MapObj = {
      type: 'cluster',
      value: {
        count: 3,
        location: { lat: 52.23, lng: 21.01 },
      },
    };
    mockedUseFacilities.mockReturnValue([clusterObj]);

    renderMap();

    expect(screen.queryByTestId('popup')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('marker'));
    expect(mockSetView).toHaveBeenCalledWith([52.23, 21.01], 10);
  });

  it('shows facility selector popup at max zoom and selects clicked facility', () => {
    mockZoom = mockMaxZoom;
    const setSelectedFacility = jest.fn();
    const setIsLeftPanelVisible = jest.fn();

    const clusterObj: MapObj = {
      type: 'cluster',
      value: {
        count: 2,
        location: { lat: 52.23, lng: 21.01 },
        facilities: [
          { id: 10, name: 'Aqua Center' },
          { id: 20, name: 'Zdrofit' },
        ],
      },
    };
    mockedUseFacilities.mockReturnValue([clusterObj]);

    renderMap({ setSelectedFacility, setIsLeftPanelVisible });

    expect(mockedUseFacilities).toHaveBeenLastCalledWith(
      expect.anything(),
      { includeFacilities: true }
    );

    const popup = screen.getByTestId('popup');
    expect(popup).toBeInTheDocument();
    expect(screen.getByText('selectFacility')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('marker'));
    expect(mockSetView).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Zdrofit' }));
    expect(setSelectedFacility).toHaveBeenCalledWith(20);
    expect(setIsLeftPanelVisible).toHaveBeenCalledWith(true);
    expect(mockClosePopup).toHaveBeenCalled();
  });
});
