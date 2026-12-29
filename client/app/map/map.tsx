import React, { useContext, useEffect, useState } from 'react';
import useLocation from '../hooks/useLocation';
import {
  Marker as LeafletMarker, useMap
} from 'react-leaflet';
import { divIcon, LeafletEvent, ResizeEvent } from 'leaflet';
import MapWrapper from './map-wrapper';
import ClusterPopup from './cluster-popup';
import { DataContext } from './data-context';
import {
  FacilityCluster, FacilitySingleton, isSingleton, LatLngBounds, MapObj
} from '../lib/services/facilities';
import useFacilities from '../hooks/useFacilities';

function getMarkerKey(obj: MapObj) {
  if (isSingleton(obj))
    return obj.value.id;
  
  const { lng, lat } = obj.value.location;
  return `${lng},${lat}`;
}

function getClusterMarkerHTML(displayNumber: number) {
  return `<div class='rounded-full bg-white border-4 border-[#4698d0] w-10 `
    + `h-10 flex items-center justify-center cursor-pointer font-bold `
    + `text-black text-[15px]'>${displayNumber}</div>`;
}

function ClusterMarker({
  cluster,
  isMaxZoom
}: {
  cluster: FacilityCluster,
  isMaxZoom: boolean
}) {
  const map = useMap();

  const handleClick = () => {
    if (isMaxZoom || map.getZoom() >= map.getMaxZoom())
      return;

    const location: [number, number] = [
      cluster.location.lat, cluster.location.lng
    ];
    map.setView(location, map.getZoom() + 1);
  };

  return (
    <LeafletMarker
      position={cluster.location}
      eventHandlers={{
        click: handleClick
      }}
      icon={divIcon({
        html: getClusterMarkerHTML(cluster.count),
        className: '',
        iconSize: [40, 40],
        iconAnchor: [20, 20],
        popupAnchor: [0, -20]
      })}
    >
      {isMaxZoom && <ClusterPopup facilities={cluster.facilities} />}
    </LeafletMarker>
  );
}

function SingletonMarker({ object }: { object: FacilitySingleton }) {
  const {
    setSelectedFacility, setIsLeftPanelVisible
  } = useContext(DataContext);

  const handleClick = () => {
    setSelectedFacility!(object.id);
    setIsLeftPanelVisible(true);
  }

  return (
    <LeafletMarker
      position={[object.location.lat, object.location.lng]}
      eventHandlers={{
        click: handleClick
      }}
    />
  );
}

function Marker({ obj, isMaxZoom }: { obj: MapObj, isMaxZoom: boolean }) {
  if (obj.type === 'singleton')
    return <SingletonMarker object={obj.value as FacilitySingleton} />;
  if (obj.type === 'cluster')
    return (
      <ClusterMarker
        cluster={obj.value as FacilityCluster}
        isMaxZoom={isMaxZoom}
      />
    );
}

function toBounds(mapBounds: any): LatLngBounds {
  const sw = mapBounds.getSouthWest();
  const ne = mapBounds.getNorthEast();

  return {
    southWest: { lat: sw.lat, lng: sw.lng },
    northEast: { lat: ne.lat, lng: ne.lng }
  };
}

export default function MapContents() {
  const { requestLocation } = useLocation();

  const {
    searchParams
  } = useContext(DataContext);

  const { setMapBounds } = searchParams;

  const defaultZoom = 9;
  const [zoom, setZoom] = useState(defaultZoom);
  const [isMaxZoom, setIsMaxZoom] = useState(false);

  const objects = useFacilities(searchParams, {
    includeFacilities: isMaxZoom
  });

  const defaultCenter = { lat: 52.2297, lng: 21.0122 }; // Warsaw
  const [center, setCenter] = useState(defaultCenter);

  useEffect(() => {
    requestLocation(location => {
      setCenter(
        { lat: location.coords.latitude, lng: location.coords.longitude }
      );
    });
  }, []);

  const handleBoundsChange = (e: ResizeEvent) => {
    const currentZoom = e.target.getZoom();
    setCenter(e.target.getCenter());
    setZoom(currentZoom);
    setIsMaxZoom(currentZoom >= e.target.getMaxZoom());
    setMapBounds(toBounds(e.target.getBounds()));
  }

  return (
    <div className='flex-1'>
      <MapWrapper
        zoom={zoom}
        center={center}
        eventHandlers={{
          dragend: handleBoundsChange,
          zoomend: handleBoundsChange,
          ready: (e: LeafletEvent) => {
            const currentZoom = e.target.getZoom();
            setIsMaxZoom(currentZoom >= e.target.getMaxZoom());
            setMapBounds(toBounds(e.target.getBounds()));
          }
        }}
      >
        {objects.map(obj => (
          <Marker obj={obj} isMaxZoom={isMaxZoom} key={getMarkerKey(obj)} />
        ))}
      </MapWrapper>
    </div>
  );
}