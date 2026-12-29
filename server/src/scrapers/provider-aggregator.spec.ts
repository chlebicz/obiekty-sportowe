import ProviderAggregator from './provider-aggregator';
import { CreateFacilityParams } from '../facilities/facilities.service';
import { GeminiMatcher } from './gemini-matcher';

jest.setTimeout(30000);

const createFacility = (
  overrides: Partial<CreateFacilityParams>,
): CreateFacilityParams => ({
  name: 'Default Gym',
  streetName: 'Default St',
  streetNumber: '1',
  city: 'Test City',
  location: { lat: 50.0, lng: 20.0 },
  cards: [],
  description: '',
  district: '',
  email: '',
  fanpage: '',
  flatNumber: '',
  images: [],
  open24h: false,
  openHours: [],
  phone: '',
  postalCode: '',
  seasonal: false,
  serviceTypes: [],
  sources: [],
  website: '',
  filters: [],
  ...overrides,
});

describe('ProviderAggregator (real Gemini API)', () => {
  let aggregator: ProviderAggregator;

  beforeAll(() => {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error(
        'GEMINI_API_KEY environment variable must be set to run ProviderAggregator tests',
      );
    }
    aggregator = new ProviderAggregator(new GeminiMatcher());
  });

  it('should merge facilities when location is close and they represent the same facility', async () => {
    const f1 = createFacility({
      name: 'Test Gym Warszawa',
      streetName: 'Zielona',
      streetNumber: '26',
      city: 'Warszawa',
      cards: ['MultiSport'],
      location: { lat: 52.0, lng: 21.0 },
    });
    const f2 = createFacility({
      name: 'Test Gym',
      streetName: 'Zielona',
      streetNumber: '26',
      city: 'Warszawa',
      cards: ['Medicover'],
      location: { lat: 52.0001, lng: 21.0001 },
    });

    const result = await aggregator.combineTwoSets([f1], [f2]);

    expect(result).toHaveLength(1);
    expect(result[0].cards).toEqual(['MultiSport', 'Medicover']);
  });

  it('should merge facilities when street number appears in street name', async () => {
    const f1 = createFacility({
      name: 'Super Gym',
      streetName: 'Zielona',
      streetNumber: '10',
      city: 'Kraków',
      cards: ['MultiSport'],
      location: { lat: 50.0, lng: 20.0 },
    });
    const f2 = createFacility({
      name: 'Super Gym',
      streetName: 'Zielona 10',
      streetNumber: '10',
      city: 'Kraków',
      cards: ['Medicover'],
      location: { lat: 50.0001, lng: 20.0001 },
    });

    const result = await aggregator.combineTwoSets([f1], [f2]);

    expect(result).toHaveLength(1);
    expect(result[0].cards).toEqual(['MultiSport', 'Medicover']);
  });

  it('should not merge facilities when location is close but they are different brands', async () => {
    const f1 = createFacility({
      name: 'Fitness Platinum',
      streetName: 'Targowa',
      streetNumber: '72',
      city: 'Warszawa',
      location: { lat: 52.0, lng: 21.0 },
    });
    const f2 = createFacility({
      name: 'CityFit',
      streetName: 'Targowa',
      streetNumber: '72',
      city: 'Warszawa',
      location: { lat: 52.0001, lng: 21.0001 },
    });

    const result = await aggregator.combineTwoSets([f1], [f2]);

    expect(result).toHaveLength(2);
  });

  it('should not merge facilities that are far apart or in different cities', async () => {
    const f1 = createFacility({
      name: 'Gym A',
      city: 'Warszawa',
      location: { lat: 52.2297, lng: 21.0122 },
    });
    const f2 = createFacility({
      name: 'Gym A',
      city: 'Warszawa',
      location: { lat: 52.3, lng: 21.1 },
    });
    const f3 = createFacility({
      name: 'Gym A',
      city: 'Kraków',
      location: { lat: 52.2297, lng: 21.0122 },
    });

    const result = await aggregator.combineTwoSets([f1], [f2, f3]);

    expect(result).toHaveLength(3);
  });
});
