import { DummyMultisportFetcher, MultisportTransformer } from './multisport';

describe(DummyMultisportFetcher, () => {
  it('retrieves provided data', async () => {
    const fetcher = new DummyMultisportFetcher([
      {} as any,
      {} as any,
      {} as any,
    ]);

    await expect(fetcher.fetchAll()).resolves.toHaveLength(3);
  });
});

describe(MultisportTransformer, () => {
  type MultisportInput = Parameters<
    MultisportTransformer['constructDbObject']
  >[0];
  const transformer = new MultisportTransformer({}, {}, {});
  const baseItem: MultisportInput = {
    uid: 1,
    title: 'Test Gym',
    lat: 52.23,
    lng: 21.01,
    address: 'ul. Testowa 1',
    postcode: '00-001',
    city: 'Warszawa',
    address_full: 'ul. Testowa 1 00-001 Warszawa',
  };

  it('keeps full http/https logo URLs as-is', () => {
    const result = transformer.constructDbObject({
      ...baseItem,
      logo: 'https://d15yi455k335w7.cloudfront.net/facility_search_engine/facilities/logos/logo.jpg',
    });

    expect(result.images).toEqual([
      'https://d15yi455k335w7.cloudfront.net/facility_search_engine/facilities/logos/logo.jpg',
    ]);
  });

  it('prepends benefitsystems domain for relative logo paths', () => {
    const result = transformer.constructDbObject({
      ...baseItem,
      logo: 'fileadmin/_processed_/a/5/logo.jpg',
    });

    expect(result.images).toEqual([
      'https://wys.benefitsystems.pl/fileadmin/_processed_/a/5/logo.jpg',
    ]);
  });

  it('returns empty images array when logo is missing', () => {
    const result = transformer.constructDbObject(baseItem);

    expect(result.images).toEqual([]);
  });
});
