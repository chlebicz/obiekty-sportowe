import {
  extractTrigrams,
  FacilitySpatialIndex,
  MapIndexFacilityRow,
  trigramSimilarity,
} from './facility-spatial-index';

describe('FacilitySpatialIndex', () => {
  const sampleRows: MapIndexFacilityRow[] = [
    {
      id: 1,
      name: 'Gym Beta',
      lng: 21.01,
      lat: 52.23,
      serviceTypes: ['gym', 'sauna'],
      filters: ['parking'],
      cards: ['MultiSport Plus'],
    },
    {
      id: 2,
      name: 'Gym Alpha',
      lng: 21.01,
      lat: 52.23,
      serviceTypes: ['gym'],
      filters: ['parking', '24h'],
      cards: ['MultiSport Plus', 'Medicover Gold'],
    },
    {
      id: 3,
      name: 'Basen Miejski',
      lng: 21.018,
      lat: 52.234,
      serviceTypes: ['swimming'],
      filters: [],
      cards: ['Medicover Gold'],
    },
    {
      id: 4,
      name: 'Kraków Fitness',
      lng: 19.945,
      lat: 50.0647,
      serviceTypes: ['gym', 'fitness'],
      filters: ['parking'],
      cards: ['MultiSport Plus'],
    },
  ];

  it('returns empty array when index is empty', () => {
    const index = new FacilitySpatialIndex([]);
    expect(
      index.query({
        bounds: { swLat: 49, swLng: 14, neLat: 54, neLng: 24 },
      }),
    ).toEqual([]);
  });

  it('clusters co-located facilities even at max zoom and includes sorted facilities when requested', () => {
    const index = new FacilitySpatialIndex(sampleRows);

    const results = index.query({
      bounds: { swLat: 52.225, swLng: 21.0, neLat: 52.235, neLng: 21.02 },
      includeFacilities: true,
    });

    const cluster = results.find((r) => r.type === 'cluster');
    const singleton = results.find((r) => r.type === 'singleton');

    expect(cluster).toEqual({
      type: 'cluster',
      value: {
        count: 2,
        location: { lng: 21.01, lat: 52.23 },
        facilities: [
          { id: 2, name: 'Gym Alpha' },
          { id: 1, name: 'Gym Beta' },
        ],
      },
    });
    expect(singleton).toEqual({
      type: 'singleton',
      value: {
        id: 3,
        location: { lng: 21.018, lat: 52.234 },
      },
    });
  });

  it('omits facilities array from clusters when includeFacilities is false', () => {
    const index = new FacilitySpatialIndex(sampleRows);

    const results = index.query({
      bounds: { swLat: 52.225, swLng: 21.0, neLat: 52.235, neLng: 21.02 },
      includeFacilities: false,
    });

    const cluster = results.find((r) => r.type === 'cluster');
    expect(cluster).toBeDefined();
    expect(
      cluster?.type === 'cluster' && cluster.value.facilities,
    ).toBeUndefined();
  });

  it('clusters nearby points when zoomed out and separates distant cities', () => {
    const index = new FacilitySpatialIndex(sampleRows);

    const results = index.query({
      bounds: { swLat: 49, swLng: 14, neLat: 54, neLng: 24 },
    });

    // Warsaw (3 points) should be clustered, Kraków (1 point) should be a singleton
    expect(results).toHaveLength(2);
    const cluster = results.find((r) => r.type === 'cluster');
    const singleton = results.find((r) => r.type === 'singleton');

    expect(cluster?.type === 'cluster' && cluster.value.count).toBe(3);
    expect(singleton).toEqual({
      type: 'singleton',
      value: { id: 4, location: { lng: 19.945, lat: 50.0647 } },
    });
  });

  it('filters by serviceTypes, filters, and cards using AND semantics (array containment)', () => {
    const index = new FacilitySpatialIndex(sampleRows);

    const gymAndSauna = index.query({
      bounds: { swLat: 49, swLng: 14, neLat: 54, neLng: 24 },
      serviceTypes: ['gym', 'sauna'],
    });
    expect(gymAndSauna).toEqual([
      {
        type: 'singleton',
        value: { id: 1, location: { lng: 21.01, lat: 52.23 } },
      },
    ]);

    const medicoverGold = index.query({
      bounds: { swLat: 52.225, swLng: 21.0, neLat: 52.235, neLng: 21.02 },
      cards: ['Medicover Gold'],
    });
    expect(medicoverGold).toHaveLength(2);
    expect(
      medicoverGold
        .map((r) => (r.type === 'singleton' ? r.value.id : -1))
        .sort(),
    ).toEqual([2, 3]);

    const unknownCard = index.query({
      bounds: { swLat: 49, swLng: 14, neLat: 54, neLng: 24 },
      cards: ['NonExistentCard'],
    });
    expect(unknownCard).toEqual([]);
  });

  it('filters by fuzzy name similarity including Polish characters and supports includeFacilities', () => {
    const index = new FacilitySpatialIndex(sampleRows);

    const krakow = index.query({
      bounds: { swLat: 49, swLng: 14, neLat: 54, neLng: 24 },
      name: 'Kraków Fitnes',
    });
    expect(krakow).toEqual([
      {
        type: 'singleton',
        value: { id: 4, location: { lng: 19.945, lat: 50.0647 } },
      },
    ]);

    const gyms = index.query({
      bounds: { swLat: 52.225, swLng: 21.0, neLat: 52.235, neLng: 21.02 },
      name: 'Gym',
      includeFacilities: true,
    });
    expect(gyms).toEqual([
      {
        type: 'cluster',
        value: {
          count: 2,
          location: { lng: 21.01, lat: 52.23 },
          facilities: [
            { id: 2, name: 'Gym Alpha' },
            { id: 1, name: 'Gym Beta' },
          ],
        },
      },
    ]);
  });

  it('computes pg_trgm-compatible trigram similarity', () => {
    const a = extractTrigrams('Fitness Club');
    const b = extractTrigrams('Fitnes Club');
    const c = extractTrigrams('Basen');

    expect(trigramSimilarity(a, b)).toBeGreaterThan(0.5);
    expect(trigramSimilarity(a, c)).toBeLessThan(0.1);
  });

  it('handles 10,000 facilities efficiently and preserves total point counts', () => {
    const rows: MapIndexFacilityRow[] = [];
    for (let i = 0; i < 10000; i++) {
      rows.push({
        id: i + 1,
        name: `Facility ${i}`,
        lng: 14 + (i % 100) * 0.1,
        lat: 49 + Math.floor(i / 100) * 0.05,
        serviceTypes: i % 2 === 0 ? ['gym'] : ['swimming'],
        filters: i % 3 === 0 ? ['parking'] : [],
        cards: ['MultiSport'],
      });
    }

    const index = new FacilitySpatialIndex(rows);
    const results = index.query({
      bounds: { swLat: 48.5, swLng: 13.5, neLat: 54.5, neLng: 24.5 },
    });

    const totalCount = results.reduce(
      (sum, item) => sum + (item.type === 'cluster' ? item.value.count : 1),
      0,
    );
    expect(totalCount).toBe(10000);
    expect(results.length).toBeLessThan(100);
  });
});
